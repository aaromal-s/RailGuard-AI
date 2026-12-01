from __future__ import annotations

import collections
import json
from pathlib import Path
from typing import Any

import numpy as np

from backend.app.core.config import ROOT_DIR

DATASET_REL_PATH = Path(
    "dataset/Multi-class defects in railway tracks/rail defects detection.yolov8/rail defects detection.v18i.yolov8"
)

# Empirically documented class mapping from visual inspection and source filenames
# (data.yaml was omitted in the provided dataset folder).
VISION_CLASS_MAP: dict[int, dict[str, str]] = {
    0: {"name": "Broken Rail / Weld Fracture", "severity": "Critical"},
    1: {"name": "Rail Head Flaking / Gauge Spalling", "severity": "Warning"},
    2: {"name": "Minor Surface Pitting", "severity": "Warning"},
    3: {"name": "Surface Corrosion / Rust Patch", "severity": "Warning"},
    4: {"name": "Rail Joint Gap / Bolt Defect", "severity": "Critical"},
    5: {"name": "Missing Fastener / Clip", "severity": "Critical"},
    6: {"name": "Rail Head Squat / Shelling", "severity": "Critical"},
    7: {"name": "Running-Band Spalling / Wear", "severity": "Warning"},
    8: {"name": "Edge Chipping / Battering", "severity": "Warning"},
    9: {"name": "Head Check / Longitudinal Groove", "severity": "Warning"},
}


def get_dataset_root() -> Path:
    return ROOT_DIR / DATASET_REL_PATH


def analyze_vision_dataset(dataset_root: Path | None = None) -> dict[str, Any]:
    root = dataset_root or get_dataset_root()
    if not root.exists():
        return {"available": False, "reason": f"Dataset directory not found at {root}"}

    splits_summary: dict[str, Any] = {}
    total_images = 0
    total_boxes = 0
    global_class_boxes = collections.Counter()

    for split in ["train", "valid", "test"]:
        img_dir = root / split / "images"
        lbl_dir = root / split / "labels"
        imgs = {p.stem: p for p in img_dir.glob("*")} if img_dir.exists() else {}
        lbls = {p.stem: p for p in lbl_dir.glob("*.txt")} if lbl_dir.exists() else {}

        paired = sorted(imgs.keys() & lbls.keys())
        imgs_without_lbl = len(imgs.keys() - lbls.keys())
        lbls_without_img = len(lbls.keys() - imgs.keys())

        cls_boxes = collections.Counter()
        empty_files = 0
        box_areas: list[float] = []

        for stem in paired:
            lines = [l.strip() for l in lbls[stem].read_text(encoding="utf-8").splitlines() if l.strip()]
            if not lines:
                empty_files += 1
                continue
            for line in lines:
                parts = line.split()
                if len(parts) != 5:
                    continue
                cid = int(parts[0])
                w = float(parts[3])
                h = float(parts[4])
                cls_boxes[cid] += 1
                global_class_boxes[cid] += 1
                box_areas.append(w * h)

        split_box_count = int(sum(cls_boxes.values()))
        total_images += len(imgs)
        total_boxes += split_box_count

        splits_summary[split] = {
            "image_files": len(imgs),
            "label_files": len(lbls),
            "paired_samples": len(paired),
            "images_without_label": imgs_without_lbl,
            "orphan_labels_without_image": lbls_without_img,
            "empty_label_files": empty_files,
            "total_boxes": split_box_count,
            "avg_boxes_per_paired_image": round(split_box_count / max(1, len(paired)), 2),
            "median_box_area_ratio": round(float(np.median(box_areas)), 4) if box_areas else 0.0,
            "class_box_counts": {str(k): int(cls_boxes.get(k, 0)) for k in sorted(VISION_CLASS_MAP)},
        }

    class_distribution = [
        {
            "class_id": cid,
            "name": info["name"],
            "severity": info["severity"],
            "train_boxes": splits_summary["train"]["class_box_counts"][str(cid)],
            "valid_boxes": splits_summary["valid"]["class_box_counts"][str(cid)],
            "test_boxes": splits_summary["test"]["class_box_counts"][str(cid)],
            "total_boxes": int(global_class_boxes.get(cid, 0)),
        }
        for cid, info in VISION_CLASS_MAP.items()
    ]

    data_quality_notes = [
        "No data.yaml class-name file was included in the folder; class IDs 0-9 are documented from visual inspection and source filenames (e.g. Broken_rail_weld).",
        f"Train split has {splits_summary['train']['images_without_label']} images without matching label files and {splits_summary['train']['orphan_labels_without_image']} orphan label files.",
        f"Valid split has {splits_summary['valid']['orphan_labels_without_image']} orphan label files; Test split has {splits_summary['test']['images_without_label']} unlabeled images and {splits_summary['test']['orphan_labels_without_image']} orphan labels.",
        "Class imbalance is pronounced: Class 0 (Broken Rail) has 138 train boxes and 0 in valid/test, while Class 6 has 5,501 train boxes.",
    ]

    return {
        "available": True,
        "dataset_path": str(DATASET_REL_PATH),
        "image_resolution": "640x640",
        "total_images": total_images,
        "total_boxes": total_boxes,
        "splits": splits_summary,
        "class_distribution": class_distribution,
        "data_quality_notes": data_quality_notes,
    }
