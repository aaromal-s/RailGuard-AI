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
