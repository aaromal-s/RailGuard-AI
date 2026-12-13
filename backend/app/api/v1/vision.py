from __future__ import annotations

import functools
import io
import json
import os
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status
from PIL import Image
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.api.deps import get_current_user, require_roles
from backend.app.core.config import ROOT_DIR, get_settings
from backend.app.db.models import AuditEvent, User
from backend.app.db.session import get_db
from backend.app.services.audit import log_audit_event
from ml.vision.dataset_analyzer import VISION_CLASS_MAP, analyze_vision_dataset, get_dataset_root
from ml.vision.train_vision import detect_defects_in_image, prepare_rgb_image

router = APIRouter(tags=["vision-dataset"])


def _read_ground_truth_boxes(root: Path, split: str, stem: str) -> list[dict[str, Any]]:
    lbl_path = root / split / "labels" / f"{stem}.txt"
    if not lbl_path.exists():
        return []
    boxes = []
    for idx, line in enumerate(lbl_path.read_text(encoding="utf-8").splitlines()):
        parts = line.strip().split()
        if len(parts) != 5:
            continue
        cid = int(parts[0])
        xc, yc, w, h = float(parts[1]), float(parts[2]), float(parts[3]), float(parts[4])
        info = VISION_CLASS_MAP.get(cid, {"name": f"Class {cid}", "severity": "Warning"})
        boxes.append(
            {
                "id": f"gt-{idx + 1}",
                "class_id": cid,
                "category": info["name"],
                "severity": info["severity"],
                "xPct": round((xc - w / 2.0) * 100.0, 1),
                "yPct": round((yc - h / 2.0) * 100.0, 1),
                "wPct": round(w * 100.0, 1),
                "hPct": round(h * 100.0, 1),
            }
        )
    return boxes


@router.get("/vision/dataset-metrics")
def get_vision_dataset_metrics(user: User = Depends(get_current_user)):
    settings = get_settings()
    metrics_path = settings.artifacts_path / "vision-v1.0.0" / "vision_metrics.json"
    if metrics_path.exists():
        return json.loads(metrics_path.read_text(encoding="utf-8"))
    report = analyze_vision_dataset()
    return {"dataset_report": report, "version_tag": None}


def _get_samples_root() -> Path:
    full_root = get_dataset_root()
    if full_root.exists():
        return full_root
    return ROOT_DIR / "data" / "vision_samples"


@functools.lru_cache(maxsize=1)
def _collect_vision_samples() -> tuple[bool, tuple[dict[str, Any], ...]]:
    root = _get_samples_root()
    if not root.exists():
        return False, ()

    samples: list[dict[str, Any]] = []
    covered_classes: set[int] = set()

    # Include diverse test samples covering classes 1..9 and one C0 train sample
    for split in ["test", "train"]:
        img_dir = root / split / "images"
        lbl_dir = root / split / "labels"
        if not img_dir.exists() or not lbl_dir.exists():
            continue
        scanned = 0
        with os.scandir(lbl_dir) as entries:
            for entry in entries:
                if not entry.name.endswith(".txt"):
                    continue
                scanned += 1
                stem = entry.name[:-4]
                img_p = img_dir / f"{stem}.jpg"
                if not img_p.exists():
                    continue
                if split == "train":
                    raw_lbl = Path(entry.path).read_text(encoding="utf-8")
                    if not any(ln.startswith("0 ") for ln in raw_lbl.splitlines()):
                        if scanned >= 1500:
                            break
                        continue
                boxes = _read_ground_truth_boxes(root, split, stem)
                if not boxes:
                    continue
                cids = {b["class_id"] for b in boxes}
                if split == "test" and len(samples) >= 7 and not (cids - covered_classes):
                    continue
                if cids - covered_classes or len(samples) < 4:
                    covered_classes |= cids
                    samples.append(
                        {
                            "split": split,
                            "filename": img_p.name,
                            "image_url": f"/api/v1/vision/samples/{split}/{img_p.name}",
                            "ground_truth_count": len(boxes),
                            "classes": sorted({b["category"] for b in boxes}),
                            "ground_truth_boxes": boxes,
                        }
                    )
                if len(samples) >= 8:
                    break
        if len(samples) >= 8:
            break

    return True, tuple(samples)


@router.get("/vision/samples")
def list_vision_samples(user: User = Depends(get_current_user)):
    available, samples = _collect_vision_samples()
    return {"available": available, "samples": list(samples)}


@router.get("/vision/samples/{split}/{filename}")
def get_vision_sample_image(
    split: str,
    filename: str,
    user: User = Depends(get_current_user),
):
    if split not in {"train", "valid", "test"}:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid split")
    safe_name = Path(filename).name
    if safe_name != filename:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid filename")
    root = _get_samples_root()
    target = (root / split / "images" / safe_name).resolve()
    if not str(target).startswith(str((root / split / "images").resolve())) or not target.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Sample image not found")
    return Response(
        content=target.read_bytes(),
        media_type="image/jpeg",
        headers={"Cache-Control": "private, max-age=3600"},
    )


@router.post("/vision/detect")
async def detect_image_defects(
    segment_code: str = Form(default="CORR-01-UP-0300"),
    inspected_at: str = Form(default="2026-12-01"),
    sample_split: str | None = Form(default=None),
    sample_filename: str | None = Form(default=None),
    file: UploadFile | None = File(default=None),
    user: User = Depends(require_roles("inspector", "admin")),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    bundle_path = settings.artifacts_path / "vision-v1.0.0" / "vision_bundle.joblib"
    if not bundle_path.exists():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Trained vision bundle not found; run python -m ml.vision.train_vision",
        )

    gt_boxes: list[dict[str, Any]] = []
    source_name = ""

    if sample_split and sample_filename:
        if sample_split not in {"train", "valid", "test"}:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid sample_split")
        safe_name = Path(sample_filename).name
        root = _get_samples_root()
        img_path = root / sample_split / "images" / safe_name
        if not img_path.is_file():
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dataset sample image not found")
        im = Image.open(img_path)
        gt_boxes = _read_ground_truth_boxes(root, sample_split, img_path.stem)
        source_name = f"{sample_split}/{safe_name}"
    elif file is not None:
        raw = await file.read()
        if not raw:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded image is empty")
        if len(raw) > 20 * 1024 * 1024:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail="Uploaded image exceeds 20 MB size limit",
            )
        try:
            opened = Image.open(io.BytesIO(raw))
            im = prepare_rgb_image(opened, max_side=1024)
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Could not read uploaded image (use JPG, PNG, or WEBP): {exc}",
            ) from exc
        source_name = file.filename or "uploaded_image.jpg"
    else:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Provide an image file or sample reference")

    try:
        result = detect_defects_in_image(im, bundle_path=bundle_path)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Visual defect analysis could not process image: {exc}",
        ) from exc
    log_audit_event(
        db,
        actor_id=user.id,
        action="vision_defect_detection_run",
        entity_type="track_segment",
        entity_id=(segment_code or "CORR-01-UP-0300")[:64],
        details={
            "source": source_name,
            "inspected_at": inspected_at,
            "overall_condition": result["overall_condition"],
            "detections_count": len(result["detections"]),
        },
    )
    db.commit()

    return {
        "simulated": False,
        "segment_code": segment_code,
        "inspected_at": inspected_at,
        "source_image": source_name,
        "model_version": result["model_version"],
        "model_name": result["model_name"],
        "overall_condition": result["overall_condition"],
        "defects": result["detections"],
        "ground_truth_boxes": gt_boxes,
    }


@router.get("/vision/recent-by-segment")
def get_recent_vision_by_segment(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    events = db.scalars(
        select(AuditEvent)
        .where(AuditEvent.action == "vision_defect_detection_run")
        .order_by(AuditEvent.created_at.desc(), AuditEvent.id.desc())
        .limit(100)
    ).all()
    latest_by_segment: dict[str, dict[str, Any]] = {}
    for ev in events:
        seg_code = ev.entity_id
        if seg_code in latest_by_segment:
            continue
        details = ev.details_json or {}
        latest_by_segment[seg_code] = {
            "segment_code": seg_code,
            "overall_condition": details.get("overall_condition", "Warning"),
            "detections_count": details.get("detections_count", 0),
            "source": details.get("source"),
            "inspected_at": details.get("inspected_at"),
            "run_at": ev.created_at,
        }
    return {"items": latest_by_segment}
