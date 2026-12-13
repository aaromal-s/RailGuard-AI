from __future__ import annotations

import json
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any

import joblib
import numpy as np
from PIL import Image, ImageDraw, ImageFile, ImageOps
from sklearn.cluster import MiniBatchKMeans
from sklearn.ensemble import ExtraTreesClassifier, HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score

from backend.app.core.config import get_settings
from ml.vision.dataset_analyzer import VISION_CLASS_MAP, analyze_vision_dataset, get_dataset_root

ImageFile.LOAD_TRUNCATED_IMAGES = True
Image.MAX_IMAGE_PIXELS = 40_000_000


def prepare_rgb_image(image: Image.Image, max_side: int = 1024) -> Image.Image:
    """Eagerly load, normalize EXIF orientation, convert to RGB, and cap oversized uploads."""
    image.load()
    if getattr(image, "is_animated", False):
        image.seek(0)
    im = ImageOps.exif_transpose(image)
    im_rgb = im.convert("RGB")
    w, h = im_rgb.size
    longest = max(w, h)
    if longest > max_side:
        scale = max_side / float(longest)
        new_size = (max(16, int(round(w * scale))), max(16, int(round(h * scale))))
        im_rgb = im_rgb.resize(new_size, Image.Resampling.BILINEAR)
    return im_rgb


def extract_patch_features(
    patch_rgb: Image.Image,
    rel_w: float = 0.25,
    rel_h: float = 0.25,
    rel_xc: float = 0.5,
    rel_yc: float = 0.5,
    already_resized: bool = False,
) -> np.ndarray:
    """
    Extract pure visual appearance features from an RGB image patch (scale/position-invariant
    so YOLO bounding-box size priors never leak into open-world uploaded images):
      - Resized 24x24 RGB stats, chromatic spread/warmth & 6-bin channel histograms (28 dims)
      - Directional gradient energy, anisotropy, Laplacian edge variance & dark-crack ratio (12 dims)
      - Center-vs-ring spatial contrast (4 dims)
      - Spatial 2x2 quadrant luminance mean/std (8 dims)
    Total: 52 appearance features.
    """
    _ = (rel_w, rel_h, rel_xc, rel_yc)  # Intentionally unused to avoid box-size leakage
    im24 = patch_rgb if already_resized and patch_rgb.size == (24, 24) else patch_rgb.resize((24, 24), Image.Resampling.BILINEAR)
    arr = np.asarray(im24, dtype=np.float32) / 255.0  # (24, 24, 3)

    # RGB mean, std (6 dims)
    rgb_mean = arr.mean(axis=(0, 1))
    rgb_std = arr.std(axis=(0, 1))

    # Chromatic domain features: saturation, rust/warmth, green foliage & blue sky separation (4 dims)
    max_rgb = np.max(arr, axis=2)
    min_rgb = np.min(arr, axis=2)
    ch_spread = max_rgb - min_rgb
    sat = ch_spread / (max_rgb + 1e-3)
    green_excess = arr[:, :, 1] - np.maximum(arr[:, :, 0], arr[:, :, 2])
    blue_excess = arr[:, :, 2] - arr[:, :, 0]
    chroma_feats = np.array(
        [
            float(sat.mean()),
            float(ch_spread.std()),
            float(green_excess.mean()),
            float(blue_excess.mean()),
        ],
        dtype=np.float32,
    )

    # Coarse 6-bin RGB histograms (18 dims)
    hist_feats = []
    for ch in range(3):
        h, _ = np.histogram(arr[:, :, ch], bins=6, range=(0.0, 1.0))
        hist_feats.append(h.astype(np.float32) / max(1.0, float(arr.shape[0] * arr.shape[1])))
    hist_vec = np.concatenate(hist_feats)

    # Luminance, directional gradients, Laplacian & dark-defect pit ratio (12 dims)
    gray = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]
    gx = np.abs(np.diff(gray, axis=1))
    gy = np.abs(np.diff(gray, axis=0))
    lap = (
        gray[:-2, 1:-1] + gray[2:, 1:-1] + gray[1:-1, :-2] + gray[1:-1, 2:] - 4.0 * gray[1:-1, 1:-1]
    )
    gray_mean = float(gray.mean())
    gray_std = float(gray.std())
    dark_pit_ratio = float(np.mean(gray < (gray_mean - 1.5 * gray_std)))

    edge_feats = np.array(
        [
            float(gx.mean()),
            float(gx.std()),
            float(gy.mean()),
            float(gy.std()),
            float(gx.mean() - gy.mean()),
            float(np.abs(lap).mean()),
            float(lap.std()),
            float(gray.min()),
            float(gray.max()),
            float(np.percentile(gray, 15)),
            float(np.percentile(gray, 85)),
            dark_pit_ratio,
        ],
        dtype=np.float32,
    )

    # Center (12x12) vs outer ring contrast (4 dims)
    center = gray[6:18, 6:18]
    ring_mask = np.ones((24, 24), dtype=bool)
    ring_mask[6:18, 6:18] = False
    ring = gray[ring_mask]
    c_mean = float(center.mean())
    r_mean = float(ring.mean())
    c_std = float(center.std())
    r_std = float(ring.std())
    ring_feats = np.array(
        [c_mean, r_mean, c_mean - r_mean, c_std / max(r_std, 1e-3)],
        dtype=np.float32,
    )

    # 2x2 quadrant stats (8 dims)
    quads = []
    for r0, r1 in [(0, 12), (12, 24)]:
        for c0, c1 in [(0, 12), (12, 24)]:
            q = gray[r0:r1, c0:c1]
            quads.extend([float(q.mean()), float(q.std())])
    quad_vec = np.array(quads, dtype=np.float32)

    return np.concatenate([rgb_mean, rgb_std, chroma_feats, hist_vec, edge_feats, ring_feats, quad_vec])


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


def _synthetic_negative_patches(count: int, seed: int = 42) -> list[np.ndarray]:
    """Generate clean rail+sleeper, smooth sky/wall, horizon, UI bar, and glare negatives."""
    rng = np.random.default_rng(seed)
    feats: list[np.ndarray] = []
    for i in range(count):
        kind = i % 7
        arr = np.zeros((64, 64, 3), dtype=np.float32)
        if kind == 0:
            # Smooth sky / painted wall / clean gradient
            c1 = rng.uniform(0.15, 0.95, size=(1, 1, 3))
            c2 = np.clip(c1 + rng.uniform(-0.2, 0.2, size=(1, 1, 3)), 0.0, 1.0)
            grad = np.linspace(0.0, 1.0, 64, dtype=np.float32).reshape(64, 1, 1)
            arr = c1 * (1.0 - grad) + c2 * grad
        elif kind == 1:
            # Clean vertical/perspective steel rails over regular concrete/wood sleepers (both full & zoomed)
            bg = rng.uniform(0.32, 0.52, size=3)
            im = Image.new("RGB", (64, 64), tuple((bg * 255).astype(int)))
            draw = ImageDraw.Draw(im)
            sl_col = tuple((rng.uniform(0.20, 0.36, size=3) * 255).astype(int))
            step = int(rng.integers(14, 28))
            for y in range(0, 64, step):
                draw.rectangle([0, y, 64, y + int(step * 0.42)], fill=sl_col)
            rail_col = tuple((rng.uniform(0.62, 0.85, size=3) * 255).astype(int))
            if i % 2 == 0:
                x_left = int(rng.integers(10, 24))
                x_right = int(rng.integers(40, 56))
                w_r = int(rng.integers(3, 7))
                draw.rectangle([x_left, 0, x_left + w_r, 64], fill=rail_col)
                if x_right + w_r < 64:
                    draw.rectangle([x_right, 0, x_right + w_r, 64], fill=rail_col)
            else:
                # Single rail crossing clean sleeper intersection (simulates 16-24% crop of clean track)
                xr = int(rng.integers(20, 40))
                w_r = int(rng.integers(6, 12))
                draw.rectangle([xr, 0, xr + w_r, 64], fill=rail_col)
            arr = np.clip(np.asarray(im, dtype=np.float32) / 255.0 + rng.normal(0.0, 0.02, size=(64, 64, 3)), 0.0, 1.0)
        elif kind == 2:
            # Uniform gravel/ballast noise texture
            base = rng.uniform(0.28, 0.60, size=(1, 1, 3))
            arr = np.clip(base + rng.normal(0.0, 0.08, size=(64, 64, 3)), 0.0, 1.0)
        elif kind == 3:
            # Outdoor sky + green foliage + wires/horizon split
            sky = np.array([rng.uniform(0.40, 0.85), rng.uniform(0.55, 0.85), rng.uniform(0.70, 0.98)])
            grass = np.array([rng.uniform(0.12, 0.35), rng.uniform(0.35, 0.68), rng.uniform(0.10, 0.30)])
            split = int(rng.integers(16, 48))
            arr[:split, :, :] = sky
            arr[split:, :, :] = grass
            im = Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8), mode="RGB")
            draw = ImageDraw.Draw(im)
            # Thin catenary wires / tree silhouettes across sky
            for _ in range(int(rng.integers(1, 4))):
                y0 = int(rng.integers(4, split))
                draw.line([(0, y0), (64, int(rng.integers(4, max(6, split))))], fill=(40, 45, 50), width=1)
            arr = np.clip(np.asarray(im, dtype=np.float32) / 255.0 + rng.normal(0.0, 0.025, size=(64, 64, 3)), 0.0, 1.0)
        elif kind == 4:
            # High-contrast document / UI bar screenshot (non-rail)
            bg = rng.uniform(0.85, 0.99)
            im = Image.new("RGB", (64, 64), (int(bg * 255), int(bg * 255), int(bg * 255)))
            draw = ImageDraw.Draw(im)
            fg = int(rng.uniform(0.08, 0.30) * 255)
            for y in range(6, 60, int(rng.integers(10, 18))):
                draw.rectangle([6, y, int(rng.integers(32, 58)), y + int(rng.integers(3, 6))], fill=(fg, fg, fg))
            arr = np.asarray(im, dtype=np.float32) / 255.0
        elif kind == 5:
            # Sunlit golden/warm wide track glare (clean steel sheen)
            im = Image.new("RGB", (64, 64), (135, 118, 98))
            draw = ImageDraw.Draw(im)
            for y in range(0, 64, 12):
                draw.line([(0, y), (64, y)], fill=(88, 74, 62), width=3)
            draw.line([(18, 64), (29, 0)], fill=(235, 200, 150), width=3)
            draw.line([(48, 64), (36, 0)], fill=(235, 200, 150), width=3)
            arr = np.clip(np.asarray(im, dtype=np.float32) / 255.0 + rng.normal(0.0, 0.03, size=(64, 64, 3)), 0.0, 1.0)
        else:
            # Clean dark/indoor natural textured surface
            base = rng.uniform(0.15, 0.55, size=(1, 1, 3))
            x_grad = np.linspace(-0.08, 0.08, 64, dtype=np.float32).reshape(1, 64, 1)
            arr = np.clip(base + x_grad + rng.normal(0.0, 0.025, size=(64, 64, 3)), 0.0, 1.0)
        im_out = Image.fromarray((arr * 255.0).astype(np.uint8), mode="RGB")
        feats.append(extract_patch_features(im_out))
    return feats


def _collect_background_patches(
    root: Path,
    split: str,
    max_patches: int = 2200,
    synthetic_count: int = 300,
    seed: int = 42,
) -> np.ndarray:
    """
    Collect real non-defect background patches (IoU < 0.02 with any GT defect box)
    from railway inspection images so the binary gate rejects clean track, ballast & sky.
    """
    rng = np.random.default_rng(seed)
    img_dir = root / split / "images"
    lbl_dir = root / split / "labels"
    imgs = {p.stem: p for p in img_dir.glob("*")} if img_dir.exists() else {}
    lbls = {p.stem: p for p in lbl_dir.glob("*.txt")} if lbl_dir.exists() else {}
    paired = sorted(imgs.keys() & lbls.keys())
    if paired:
        rng.shuffle(paired)

    feats: list[np.ndarray] = []
    scales = [0.14, 0.22, 0.30, 0.40]
    for stem in paired:
        if len(feats) >= max_patches:
            break
        gt_boxes: list[tuple[float, float, float, float]] = []
        for line in lbls[stem].read_text(encoding="utf-8").splitlines():
            parts = line.strip().split()
            if len(parts) != 5:
                continue
            xc, yc, bw, bh = float(parts[1]), float(parts[2]), float(parts[3]), float(parts[4])
            gt_boxes.append((xc - bw / 2.0, yc - bh / 2.0, bw, bh))
        if not gt_boxes:
            continue

        with Image.open(imgs[stem]) as im:
            im_rgb = im.convert("RGB")
            W, H = im_rgb.size
            added_here = 0
            for _ in range(18):
                if added_here >= 3 or len(feats) >= max_patches:
                    break
                ws = float(scales[int(rng.integers(0, len(scales)))])
                x0 = float(rng.uniform(0.0, max(0.01, 1.0 - ws)))
                y0 = float(rng.uniform(0.0, max(0.01, 1.0 - ws)))
                cand_box = (x0, y0, ws, ws)
                if any(_iou(cand_box, g) > 0.02 for g in gt_boxes):
                    continue
                px1 = int(x0 * W)
                py1 = int(y0 * H)
                px2 = min(W, int((x0 + ws) * W))
                py2 = min(H, int((y0 + ws) * H))
                if px2 - px1 < 8 or py2 - py1 < 8:
                    continue
                patch = im_rgb.crop((px1, py1, px2, py2))
                arr_small = np.asarray(patch.resize((16, 16)), dtype=np.float32) / 255.0
                if float(arr_small.std()) < 0.035:
                    continue
                feats.append(extract_patch_features(patch))
                added_here += 1

    if synthetic_count > 0:
        feats.extend(_synthetic_negative_patches(synthetic_count, seed=seed))
    return np.vstack(feats) if feats else np.empty((0, 52), dtype=np.float32)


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

    X_bg_train = _collect_background_patches(root, "train", max_patches=2200, synthetic_count=1600, seed=42)
    X_bg_valid = _collect_background_patches(root, "valid", max_patches=600, synthetic_count=420, seed=43)

    # Stage 1: Binary Defect vs Non-Defect Background Gate
    X_gate_tr = np.vstack([X_train, X_bg_train])
    y_gate_tr = np.concatenate([np.ones(len(X_train), dtype=int), np.zeros(len(X_bg_train), dtype=int)])
    X_gate_va = np.vstack([X_valid, X_bg_valid])
    y_gate_va = np.concatenate([np.ones(len(X_valid), dtype=int), np.zeros(len(X_bg_valid), dtype=int)])

    defect_gate = HistGradientBoostingClassifier(
        max_iter=150,
        max_depth=7,
        learning_rate=0.08,
        random_state=42,
    )
    defect_gate.fit(X_gate_tr, y_gate_tr)
    gate_val_pred = defect_gate.predict(X_gate_va)
    gate_val_acc = round(float(accuracy_score(y_gate_va, gate_val_pred)), 4)
    bg_fp_rate = round(float(np.mean(defect_gate.predict(X_bg_valid) == 1)), 4) if len(X_bg_valid) else 0.0
    defect_recall_gate = round(float(np.mean(defect_gate.predict(X_valid) == 1)), 4) if len(X_valid) else 1.0

    # Prototype cluster OOD stats fit on standardized training defect patches
    feat_mean = X_train.mean(axis=0).astype(np.float32)
    feat_std = np.maximum(X_train.std(axis=0), 1e-3).astype(np.float32)
    z_train = (X_train - feat_mean) / feat_std
    km = MiniBatchKMeans(n_clusters=48, random_state=42, n_init=3).fit(z_train)
    z_valid = (X_valid - feat_mean) / feat_std
    d_valid = np.min(np.linalg.norm(z_valid[:, None, :] - km.cluster_centers_[None, :, :], axis=2), axis=1)
    ood_stats = {
        "mean": feat_mean,
        "std": feat_std,
        "centers": km.cluster_centers_.astype(np.float32),
        "dist_limit": round(float(np.percentile(d_valid, 88)), 4),
    }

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
        "bundle_schema": 2,
        "selected_model": selected_name,
        "classifier": selected_clf,
        "defect_gate": defect_gate,
        "ood_stats": ood_stats,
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
        "background_gate": {
            "train_background_patches": int(len(X_bg_train)),
            "valid_background_patches": int(len(X_bg_valid)),
            "val_accuracy": gate_val_acc,
            "defect_recall": defect_recall_gate,
            "background_false_positive_rate": bg_fp_rate,
        },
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
        loaded = joblib.load(bundle_path)
        if isinstance(loaded, dict) and loaded.get("bundle_schema") == 2:
            return loaded
    except Exception:
        pass

    # Cross-Python/NumPy ABI fallback: train a compatible two-stage bundle from bundled vision_samples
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
                im_rgb = prepare_rgb_image(im)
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
        return joblib.load(bundle_path)
    X_pos = np.vstack(X_rows)
    y_pos = np.array(y_rows, dtype=np.int64)
    X_neg = np.vstack(
        [
            _collect_background_patches(samples_root, "test", max_patches=120, synthetic_count=140, seed=42),
            _collect_background_patches(samples_root, "train", max_patches=60, synthetic_count=70, seed=43),
        ]
    )
    X_gate = np.vstack([X_pos, X_neg])
    y_gate = np.concatenate([np.ones(len(X_pos), dtype=int), np.zeros(len(X_neg), dtype=int)])
    gate = HistGradientBoostingClassifier(max_iter=80, max_depth=6, random_state=42)
    gate.fit(X_gate, y_gate)

    clf = HistGradientBoostingClassifier(max_iter=80, max_depth=6, random_state=42)
    clf.fit(X_pos, y_pos)
    f_mean = X_pos.mean(axis=0).astype(np.float32)
    f_std = np.maximum(X_pos.std(axis=0), 1e-3).astype(np.float32)
    z_pos = (X_pos - f_mean) / f_std
    n_c = max(4, min(24, len(X_pos) // 3))
    km_fb = MiniBatchKMeans(n_clusters=n_c, random_state=42, n_init=3).fit(z_pos)
    d_pos = np.min(np.linalg.norm(z_pos[:, None, :] - km_fb.cluster_centers_[None, :, :], axis=2), axis=1)
    bundle = {
        "model_version": "vision-v1.0.0",
        "bundle_schema": 2,
        "selected_model": "HistGradientBoostingClassifier",
        "classifier": clf,
        "defect_gate": gate,
        "ood_stats": {
            "mean": f_mean,
            "std": f_std,
            "centers": km_fb.cluster_centers_.astype(np.float32),
            "dist_limit": round(float(max(5.5, np.percentile(d_pos, 98))), 4),
        },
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
    Two-stage multi-scale visual defect detection:
      1. Objectness / background gate (`defect_gate`) + OOD z-score guard rejects clean rail,
         ballast, sky, and out-of-distribution non-track patches.
      2. Pure-appearance defect classifier (`classifier`) labels genuine anomalies and applies
         greedy Non-Maximum Suppression (NMS, IoU > 0.35).
    """
    bundle = load_vision_bundle(str(bundle_path))
    clf = bundle["classifier"]
    defect_gate = bundle.get("defect_gate")
    ood_stats = bundle.get("ood_stats")
    class_map: dict[int, dict[str, str]] = bundle["class_map"]
    est_classes = [int(c) for c in clf.classes_]

    im_rgb = prepare_rgb_image(image, max_side=1024)
    W, H = im_rgb.size

    proposals: list[tuple[float, float, float, float, np.ndarray]] = []
    # Multi-scale candidate grid plus centered inspection window
    grid_configs: list[tuple[int, float]] = [(5, 0.16), (4, 0.24), (3, 0.34), (2, 0.46)]
    cand_norm_boxes: list[tuple[float, float, float]] = []
    for grid_n, win_scale in grid_configs:
        step = (1.0 - win_scale) / max(1, grid_n - 1)
        for gy in range(grid_n):
            for gx in range(grid_n):
                cand_norm_boxes.append((gx * step, gy * step, win_scale))
    cand_norm_boxes.append((0.36, 0.36, 0.28))

    for x_norm, y_norm, win_scale in cand_norm_boxes:
        x1 = int(x_norm * W)
        y1 = int(y_norm * H)
        x2 = min(W, int((x_norm + win_scale) * W))
        y2 = min(H, int((y_norm + win_scale) * H))
        if x2 - x1 < 8 or y2 - y1 < 8:
            continue
        patch = im_rgb.crop((x1, y1, x2, y2))
        im24 = patch.resize((24, 24), Image.Resampling.BILINEAR)
        # Filter out nearly blank / uniform flat patches using single resize
        arr24 = np.asarray(im24, dtype=np.float32) / 255.0
        if float(arr24.std()) < 0.045:
            continue
        xc = x_norm + win_scale / 2.0
        yc = y_norm + win_scale / 2.0
        feats = extract_patch_features(im24, win_scale, win_scale, xc, yc, already_resized=True)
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
    gate_probs = (
        defect_gate.predict_proba(X_prop)[:, 1]
        if defect_gate is not None
        else np.ones(len(X_prop), dtype=float)
    )
    if isinstance(ood_stats, dict) and "centers" in ood_stats:
        z_prop = (X_prop - ood_stats["mean"]) / ood_stats["std"]
        centers = ood_stats["centers"]
        # Vectorized squared Euclidean distance: ||z||^2 + ||c||^2 - 2 z @ c.T
        sq_dists = (
            np.sum(z_prop * z_prop, axis=1, keepdims=True)
            + np.sum(centers * centers, axis=1, keepdims=True).T
            - 2.0 * (z_prop @ centers.T)
        )
        cluster_dists = np.sqrt(np.maximum(0.0, np.min(sq_dists, axis=1)))
        dist_limit = float(ood_stats.get("dist_limit", 5.5))
    elif isinstance(ood_stats, dict) and "mean" in ood_stats and "std" in ood_stats:
        cluster_dists = np.mean(np.abs((X_prop - ood_stats["mean"]) / ood_stats["std"]), axis=1)
        dist_limit = 2.8
    else:
        cluster_dists = np.zeros(len(X_prop), dtype=float)
        dist_limit = 999.0

    candidates = []
    for idx, (x_pct, y_pct, w_pct, h_pct, _) in enumerate(proposals):
        p_def = float(gate_probs[idx])
        if p_def < 0.65:
            continue
        if float(cluster_dists[idx]) > dist_limit:
            continue
        best_pos = int(np.argmax(proba[idx]))
        cls_conf = float(proba[idx][best_pos])
        if cls_conf < 0.45:
            continue
        joint_conf = p_def * cls_conf
        if joint_conf < 0.35:
            continue
        cid = est_classes[best_pos]
        info = class_map.get(cid, {"name": f"Defect Class {cid}", "severity": "Warning"})
        candidates.append(
            {
                "class_id": cid,
                "category": info["name"],
                "severity": info["severity"],
                "confidence": round(joint_conf, 4),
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
