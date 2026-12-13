from __future__ import annotations

from pathlib import Path
from ml.vision.dataset_analyzer import analyze_vision_dataset, get_dataset_root
from tests.conftest import login_as


def test_provided_vision_dataset_analysis_and_api(client):
    root = get_dataset_root()
    if not root.exists():
        # Skip gracefully in CI where the local 400MB dataset folder is gitignored
        return

    report = analyze_vision_dataset(root)
    assert report["available"] is True
    assert report["splits"]["train"]["image_files"] == 6781
    assert report["splits"]["valid"]["image_files"] == 606
    assert report["splits"]["test"]["image_files"] == 310

    insp_hdr = login_as(client, "inspector")

    metrics_res = client.get("/api/v1/vision/dataset-metrics")
    assert metrics_res.status_code == 200
    assert metrics_res.json()["dataset_report"]["total_images"] == 7697

    samples_res = client.get("/api/v1/vision/samples")
    assert samples_res.status_code == 200
    samples = samples_res.json()["samples"]
    assert len(samples) >= 4

    first_sample = samples[0]
    detect_res = client.post(
        "/api/v1/vision/detect",
        data={
            "segment_code": "CORR-01-UP-0300",
            "inspected_at": "2026-12-01",
            "sample_split": first_sample["split"],
            "sample_filename": first_sample["filename"],
        },
        headers=insp_hdr,
    )
    assert detect_res.status_code == 200, detect_res.text
    body = detect_res.json()
    assert body["simulated"] is False
    assert body["model_version"] == "vision-v1.0.0"
    assert body["overall_condition"] in {"Normal", "Warning", "Critical"}
    assert len(body["ground_truth_boxes"]) >= 1

    recent_res = client.get("/api/v1/vision/recent-by-segment")
    assert recent_res.status_code == 200
    assert "CORR-01-UP-0300" in recent_res.json()["items"]

    corrs = client.get("/api/v1/corridors").json()
    if corrs:
        tl_res = client.get(f"/api/v1/corridors/{corrs[0]['id']}/timeline")
        assert tl_res.status_code == 200
        tl = tl_res.json()
        assert "periods" in tl and "snapshots" in tl


def test_vision_custom_image_upload_and_error_handling(client):
    import io
    from pathlib import Path
    from PIL import Image

    insp_hdr = login_as(client, "inspector")

    # 1. Empty upload returns clean 400
    empty_res = client.post(
        "/api/v1/vision/detect",
        data={"segment_code": "CORR-01-UP-0300", "inspected_at": "2026-12-01"},
        files={"file": ("empty.jpg", b"", "image/jpeg")},
        headers=insp_hdr,
    )
    assert empty_res.status_code == 400

    # 2. Corrupt non-image bytes return clean 400 (never 500)
    bad_res = client.post(
        "/api/v1/vision/detect",
        data={"segment_code": "CORR-01-UP-0300", "inspected_at": "2026-12-01"},
        files={"file": ("corrupt.jpg", b"not-a-valid-image", "image/jpeg")},
        headers=insp_hdr,
    )
    assert bad_res.status_code == 400

    # 3. Non-square RGBA PNG clean image should not trigger false defect alerts
    im_clean = Image.new("RGBA", (1024, 640), color=(110, 125, 138, 255))
    buf = io.BytesIO()
    im_clean.save(buf, format="PNG")
    buf.seek(0)
    clean_res = client.post(
        "/api/v1/vision/detect",
        data={"segment_code": "CORR-01-UP-0300", "inspected_at": "2026-12-01"},
        files={"file": ("clean_track.png", buf, "image/png")},
        headers=insp_hdr,
    )
    assert clean_res.status_code == 200, clean_res.text
    clean_body = clean_res.json()
    assert clean_body["overall_condition"] == "Normal"
    assert clean_body["defects"] == []

    # 4. Bundled real test defect image uploaded as raw file works cleanly
    sample_imgs = sorted(Path("data/vision_samples/test/images").glob("*.jpg"))
    if sample_imgs:
        with sample_imgs[0].open("rb") as f:
            up_res = client.post(
                "/api/v1/vision/detect",
                data={"segment_code": "CORR-01-UP-0300", "inspected_at": "2026-12-01"},
                files={"file": (sample_imgs[0].name, f, "image/jpeg")},
                headers=insp_hdr,
            )
        assert up_res.status_code == 200, up_res.text
        up_body = up_res.json()
        assert up_body["model_version"] == "vision-v1.0.0"
        assert up_body["overall_condition"] in {"Normal", "Warning", "Critical"}
