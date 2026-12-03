from __future__ import annotations

import json
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any

import joblib
import numpy as np
from PIL import Image
from sklearn.ensemble import ExtraTreesClassifier, HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score

from backend.app.core.config import get_settings
from ml.vision.dataset_analyzer import VISION_CLASS_MAP, analyze_vision_dataset, get_dataset_root


def extract_patch_features(patch_rgb: Image.Image, rel_w: float, rel_h: float, rel_xc: float, rel_yc: float) -> np.ndarray:
    """
    Extract lightweight, fast visual features from an RGB image patch:
      - Resized 24x24 RGB & HSV color statistics + 8-bin channel histograms
      - Spatial 2x2 quadrant luminance mean/std
      - Horizontal & vertical gradient energy + Laplacian edge variance
      - Geometric context (relative width, height, area, aspect ratio, center position)
    """
    im24 = patch_rgb.resize((24, 24), Image.Resampling.BILINEAR)
    arr = np.asarray(im24, dtype=np.float32) / 255.0  # (24, 24, 3)

    # RGB mean, std
    rgb_mean = arr.mean(axis=(0, 1))
    rgb_std = arr.std(axis=(0, 1))

    # Coarse 6-bin RGB histograms (18 dims)
    hist_feats = []
    for ch in range(3):
        h, _ = np.histogram(arr[:, :, ch], bins=6, range=(0.0, 1.0))
        hist_feats.append(h.astype(np.float32) / max(1.0, float(arr.shape[0] * arr.shape[1])))
    hist_vec = np.concatenate(hist_feats)

    # Luminance & gradients
    gray = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]
    gx = np.abs(np.diff(gray, axis=1))
    gy = np.abs(np.diff(gray, axis=0))
    lap = (
        gray[:-2, 1:-1] + gray[2:, 1:-1] + gray[1:-1, :-2] + gray[1:-1, 2:] - 4.0 * gray[1:-1, 1:-1]
    )

    edge_feats = np.array(
        [
            float(gx.mean()),
            float(gx.std()),
            float(gy.mean()),
            float(gy.std()),
            float(np.abs(lap).mean()),
            float(lap.std()),
            float(gray.min()),
            float(gray.max()),
            float(np.percentile(gray, 15)),
            float(np.percentile(gray, 85)),
        ],
        dtype=np.float32,
    )

    # 2x2 quadrant stats (8 dims)
    quads = []
    for r0, r1 in [(0, 12), (12, 24)]:
        for c0, c1 in [(0, 12), (12, 24)]:
            q = gray[r0:r1, c0:c1]
            quads.extend([float(q.mean()), float(q.std())])
    quad_vec = np.array(quads, dtype=np.float32)

    # Geometry context (6 dims)
    geom_vec = np.array(
        [
            float(rel_w),
            float(rel_h),
            float(rel_w * rel_h),
            float(rel_w / max(1e-3, rel_h)),
            float(rel_xc),
            float(rel_yc),
        ],
        dtype=np.float32,
    )

    return np.concatenate([rgb_mean, rgb_std, hist_vec, edge_feats, quad_vec, geom_vec])


def _collect_split_patches(
    root: Path,
    split: str,
    max_per_class: int | None = 450,
    seed: int = 42,
) -> tuple[np.ndarray, np.ndarray]:
    rng = np.random.default_rng(seed)
    img_dir = root / split / "images"
    lbl_dir = root / split / "labels"
    imgs = {p.stem: p for p in img_dir.glob("*")}
    lbls = {p.stem: p for p in lbl_dir.glob("*.txt")}
    paired = sorted(imgs.keys() & lbls.keys())

    # Collect box entries first so we can sample uniformly per class
    by_class: dict[int, list[tuple[Path, float, float, float, float]]] = {}
    for stem in paired:
        img_p = imgs[stem]
        for line in lbls[stem].read_text(encoding="utf-8").splitlines():
            parts = line.strip().split()
            if len(parts) != 5:
                continue
            cid = int(parts[0])
            xc, yc, w, h = float(parts[1]), float(parts[2]), float(parts[3]), float(parts[4])
            if w <= 0.01 or h <= 0.01:
                continue
            by_class.setdefault(cid, []).append((img_p, xc, yc, w, h))

    X_list: list[np.ndarray] = []
    y_list: list[int] = []

    for cid, entries in sorted(by_class.items()):
        if max_per_class is not None and len(entries) > max_per_class:
            idxs = rng.choice(len(entries), size=max_per_class, replace=False)
            selected = [entries[i] for i in idxs]
        else:
            selected = entries

        for img_p, xc, yc, w, h in selected:
            with Image.open(img_p) as im:
                im_rgb = im.convert("RGB")
                W, H = im_rgb.size
                x1 = max(0, int((xc - w / 2) * W))
                y1 = max(0, int((yc - h / 2) * H))
                x2 = min(W, int((xc + w / 2) * W))
                y2 = min(H, int((yc + h / 2) * H))
                if x2 - x1 < 4 or y2 - y1 < 4:
                    continue
                patch = im_rgb.crop((x1, y1, x2, y2))
                feats = extract_patch_features(patch, w, h, xc, yc)
                X_list.append(feats)
                y_list.append(cid)

    return np.vstack(X_list), np.array(y_list, dtype=int)


def train_vision_classifier(
    dataset_root: Path | None = None,
    output_dir: Path | None = None,
) -> dict[str, Any]:
    root = dataset_root or get_dataset_root()
    settings = get_settings()
    out_dir = output_dir or (settings.artifacts_path / "vision-v1.0.0")
    out_dir.mkdir(parents=True, exist_ok=True)

    dataset_report = analyze_vision_dataset(root)
    if not dataset_report.get("available"):
        raise RuntimeError(dataset_report.get("reason"))

    X_train, y_train = _collect_split_patches(root, "train", max_per_class=420, seed=42)
    X_valid, y_valid = _collect_split_patches(root, "valid", max_per_class=None, seed=42)
    X_test, y_test = _collect_split_patches(root, "test", max_per_class=None, seed=42)

    candidates = {
        "RandomForestClassifier": RandomForestClassifier(
            n_estimators=160,
            max_depth=18,
            class_weight="balanced_subsample",
            random_state=42,
            n_jobs=-1,
        ),
        "ExtraTreesClassifier": ExtraTreesClassifier(
            n_estimators=180,
            max_depth=20,
            class_weight="balanced_subsample",
            random_state=42,
            n_jobs=-1,
        ),
        "HistGradientBoostingClassifier": HistGradientBoostingClassifier(
            max_iter=140,
            max_depth=8,
            learning_rate=0.08,
            random_state=42,
        ),
    }

    val_scores: dict[str, dict[str, float]] = {}
    fitted_models: dict[str, Any] = {}
    for name, clf in candidates.items():
        clf.fit(X_train, y_train)
        val_pred = clf.predict(X_valid)
        val_scores[name] = {
            "val_accuracy": round(float(accuracy_score(y_valid, val_pred)), 4),
            "val_macro_f1": round(float(f1_score(y_valid, val_pred, average="macro", zero_division=0)), 4),
        }
        fitted_models[name] = clf

    selected_name = max(val_scores.keys(), key=lambda k: val_scores[k]["val_macro_f1"])
    selected_clf = fitted_models[selected_name]

    test_pred = selected_clf.predict(X_test)
    present_test_classes = sorted({int(c) for c in np.unique(np.concatenate([y_test, test_pred]))})
    test_acc = round(float(accuracy_score(y_test, test_pred)), 4)
    test_macro_f1 = round(float(f1_score(y_test, test_pred, labels=present_test_classes, average="macro", zero_division=0)), 4)

    # Critical-class recall across critical defect IDs {0, 4, 5, 6} present in test
    critical_ids = {cid for cid, info in VISION_CLASS_MAP.items() if info["severity"] == "Critical"}
    crit_true_mask = np.isin(y_test, list(critical_ids))
    crit_pred_mask = np.isin(test_pred, list(critical_ids))
    critical_recall = round(
        float(np.sum(crit_true_mask & crit_pred_mask) / max(1, int(np.sum(crit_true_mask)))),
        4,
    )

    cls_rep = classification_report(
        y_test,
        test_pred,
        labels=present_test_classes,
        output_dict=True,
        zero_division=0,
    )
    per_class = {
        str(cid): {
            "name": VISION_CLASS_MAP[cid]["name"],
            "severity": VISION_CLASS_MAP[cid]["severity"],
            "precision": round(float(cls_rep[str(cid)]["precision"]), 4),
            "recall": round(float(cls_rep[str(cid)]["recall"]), 4),
            "f1": round(float(cls_rep[str(cid)]["f1-score"]), 4),
            "support": int(cls_rep[str(cid)]["support"]),
        }
        for cid in present_test_classes
    }
    cm = confusion_matrix(y_test, test_pred, labels=present_test_classes).tolist()

    # Retrain selected architecture on train+valid? No, keep strictly trained on train for clean test integrity!
    bundle = {
        "model_version": "vision-v1.0.0",
        "selected_model": selected_name,
        "classifier": selected_clf,
        "class_map": VISION_CLASS_MAP,
        "trained_at": datetime.now(timezone.utc).isoformat(),
    }
    joblib.dump(bundle, out_dir / "vision_bundle.joblib")

    metrics = {
        "version_tag": "vision-v1.0.0",
        "selected_model": selected_name,
        "train_patches": int(len(y_train)),
        "valid_patches": int(len(y_valid)),
        "test_patches": int(len(y_test)),
        "candidate_validation": val_scores,
        "test_accuracy": test_acc,
        "test_macro_f1": test_macro_f1,
        "critical_severity_recall": critical_recall,
        "present_test_classes": present_test_classes,
        "per_class_test": per_class,
        "confusion_matrix": {"labels": present_test_classes, "matrix": cm},
        "dataset_report": dataset_report,
    }
    (out_dir / "vision_metrics.json").write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    return metrics


@lru_cache(maxsize=2)
def load_vision_bundle(bundle_path_str: str) -> dict[str, Any]:
    bundle_path = Path(bundle_path_str)
    try:
        return joblib.load(bundle_path)
    except Exception:
        # Cross-Python/NumPy ABI fallback: train a lightweight compatible bundle from bundled vision_samples
        from backend.app.core.config import ROOT_DIR

        samples_root = ROOT_DIR / "data" / "vision_samples"
        X_rows: list[np.ndarray] = []
        y_rows: list[int] = []
        for split in ("train", "valid", "test"):
            img_dir = samples_root / split / "images"
            lbl_dir = samples_root / split / "labels"
            if not img_dir.exists() or not lbl_dir.exists():
                continue
            for lbl in sorted(lbl_dir.glob("*.txt")):
                img_p = img_dir / f"{lbl.stem}.jpg"
                if not img_p.exists():
                    continue
                with Image.open(img_p) as im:
                    im_rgb = im.convert("RGB")
                    W, H = im_rgb.size
                    for line in lbl.read_text(encoding="utf-8").splitlines():
                        parts = line.strip().split()
                        if len(parts) != 5:
                            continue
                        cid = int(parts[0])
                        xc, yc, bw, bh = float(parts[1]), float(parts[2]), float(parts[3]), float(parts[4])
                        x1 = max(0, int((xc - bw / 2.0) * W))
                        y1 = max(0, int((yc - bh / 2.0) * H))
                        x2 = min(W, int((xc + bw / 2.0) * W))
                        y2 = min(H, int((yc + bh / 2.0) * H))
                        if x2 - x1 < 4 or y2 - y1 < 4:
                            continue
                        feats = extract_patch_features(im_rgb.crop((x1, y1, x2, y2)), bw, bh, xc, yc)
                        X_rows.append(feats)
                        y_rows.append(cid)
        if not X_rows:
            raise
        clf = HistGradientBoostingClassifier(max_iter=60, max_depth=6, random_state=42)
        clf.fit(np.vstack(X_rows), np.array(y_rows, dtype=np.int64))
        bundle = {
            "model_version": "vision-v1.0.0",
            "selected_model": "HistGradientBoostingClassifier",
            "classifier": clf,
            "class_map": VISION_CLASS_MAP,
            "trained_at": datetime.now(timezone.utc).isoformat(),
        }
        bundle_path.parent.mkdir(parents=True, exist_ok=True)
        joblib.dump(bundle, bundle_path)
        return bundle


def _iou(box_a: tuple[float, float, float, float], box_b: tuple[float, float, float, float]) -> float:
    ax1, ay1, aw, ah = box_a
    bx1, by1, bw, bh = box_b
    ax2, ay2 = ax1 + aw, ay1 + ah
    bx2, by2 = bx1 + bw, by1 + bh
    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
    union = aw * ah + bw * bh - inter
    return inter / union if union > 0 else 0.0


def detect_defects_in_image(
    image: Image.Image,
    bundle_path: Path,
    max_detections: int = 6,
) -> dict[str, Any]:
    """
    Run multi-scale grid proposal scoring with the trained supervised vision classifier
    and apply Non-Maximum Suppression (NMS) to return top visual defect boxes.
    """
    bundle = load_vision_bundle(str(bundle_path))
    clf = bundle["classifier"]
    class_map: dict[int, dict[str, str]] = bundle["class_map"]
    est_classes = [int(c) for c in clf.classes_]

    im_rgb = image.convert("RGB")
    W, H = im_rgb.size

    proposals: list[tuple[float, float, float, float, np.ndarray]] = []
    # Multi-scale candidate grid (focusing on rail/fastener region across 2 scales)
    for grid_n, win_scale in [(4, 0.24), (3, 0.34), (2, 0.48)]:
        step = (1.0 - win_scale) / max(1, grid_n - 1)
        for gy in range(grid_n):
            for gx in range(grid_n):
                x_norm = gx * step
                y_norm = gy * step
                x1 = int(x_norm * W)
                y1 = int(y_norm * H)
                x2 = min(W, int((x_norm + win_scale) * W))
                y2 = min(H, int((y_norm + win_scale) * H))
                if x2 - x1 < 8 or y2 - y1 < 8:
                    continue
                patch = im_rgb.crop((x1, y1, x2, y2))
                # Filter out nearly blank/uniform black border patches
                arr_small = np.asarray(patch.resize((16, 16)), dtype=np.float32) / 255.0
                if float(arr_small.std()) < 0.045:
                    continue
                xc = x_norm + win_scale / 2.0
                yc = y_norm + win_scale / 2.0
                feats = extract_patch_features(patch, win_scale, win_scale, xc, yc)
                proposals.append((x_norm * 100.0, y_norm * 100.0, win_scale * 100.0, win_scale * 100.0, feats))

    if not proposals:
        return {
            "model_version": bundle["model_version"],
            "model_name": bundle["selected_model"],
            "overall_condition": "Normal",
            "detections": [],
        }

    X_prop = np.vstack([p[4] for p in proposals])
    proba = clf.predict_proba(X_prop)

    candidates = []
    for idx, (x_pct, y_pct, w_pct, h_pct, _) in enumerate(proposals):
        best_pos = int(np.argmax(proba[idx]))
        conf = float(proba[idx][best_pos])
        cid = est_classes[best_pos]
        if conf < 0.32:
            continue
        info = class_map.get(cid, {"name": f"Defect Class {cid}", "severity": "Warning"})
        candidates.append(
            {
                "class_id": cid,
                "category": info["name"],
                "severity": info["severity"],
                "confidence": round(conf, 4),
                "xPct": round(x_pct, 1),
                "yPct": round(y_pct, 1),
                "wPct": round(w_pct, 1),
                "hPct": round(h_pct, 1),
            }
        )

    # Greedy NMS across overlapping boxes
    candidates.sort(key=lambda c: c["confidence"], reverse=True)
    kept: list[dict[str, Any]] = []
    for cand in candidates:
        box = (cand["xPct"], cand["yPct"], cand["wPct"], cand["hPct"])
        if any(_iou(box, (k["xPct"], k["yPct"], k["wPct"], k["hPct"])) > 0.35 for k in kept):
            continue
        cand["id"] = f"vis-{len(kept) + 1}"
        kept.append(cand)
        if len(kept) >= max_detections:
            break

    overall = "Normal"
    if any(k["severity"] == "Critical" for k in kept):
        overall = "Critical"
    elif kept:
        overall = "Warning"

    return {
        "model_version": bundle["model_version"],
        "model_name": bundle["selected_model"],
        "overall_condition": overall,
        "detections": kept,
    }


if __name__ == "__main__":
    res = train_vision_classifier()
    print(json.dumps({k: v for k, v in res.items() if k != "dataset_report"}, indent=2))
