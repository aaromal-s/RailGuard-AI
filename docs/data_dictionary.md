# Data Dictionary & Provenance

## 1. Corridor & Track Segment Schema (`data/sample/corridor.json`, `data/sample/segments.json`)
- **Corridor**: `CORR-01` (*Northbound Academic Freight & Passenger Corridor*), 2.4 km double-track (`UP`, `DOWN`), 24 segments total (12 per track, 100 m each from `0 m` to `1200 m`).
- **Stable Segment ID (`segment_code`)**: Deterministic identifier scoped to corridor, track, and start chainage (e.g., `CORR-01-UP-0000` for 0–100 m on track `UP`).
- **Geospatial Alignment (`geometry_geojson`)**: GeoJSON `LineString` coordinate pairs `[lon, lat]` stored per segment (spanning `51.5046°N`–`51.5153°N`, `-0.1151°E`–`-0.1018°E`) used directly by the Spatial Corridor Panel and Geospatial GIS Map.
- **Default Segment Length**: `100.0 m`. Source-specific `segment_length_m` is stored per inspection and required to match when computing longitudinal deltas or 30-day repeat forecasts.
- **Traffic Exposure**: Annualized gross tonnage (`traffic_exposure_value` in `MGT/year`, period `annualized_2026`). Used for tie-breaking within equal severity and forecast availability.

## 2. Canonical Inspection CSV Contract
Template downloadable at `GET /api/v1/inspection-imports/template` or in [`data/sample/canonical_template.csv`](../data/sample/canonical_template.csv).

| Column | Required | Unit / Format | Description & Validation Rules |
|---|---|---|---|
| `source_system` | Yes | String | Measuring vehicle or instrument identifier (e.g., `TRV-CAR-02`). Scopes record identity. |
| `source_record_id` | Yes | String | Unique record ID within `source_system` and `dataset_scope`. Reimporting identical payload is idempotent; conflicting payload is rejected. |
| `segment_code` | Yes | String | Must match a registered `track_segments.segment_code`. |
| `inspected_at` | Yes | ISO-8601 | Observation timestamp, normalized to UTC (`available_at` is set to server clock on live uploads). |
| `measurement_basis` | Yes | Enum | `EN_13848_D1_25M_CHORD`, `EN_13848_D2_70M_CHORD`, or `MANUAL_TROLLEY_10M`. |
| `longitudinal_level_abs_max_mm` | Yes | mm (`>= 0`, `<= 80`) | Primary severity and regression target channel. Plausible extremes (`>= 28 mm`) are preserved and flagged `flagged_review`. |
| `gauge_deviation_mm` | Optional | mm (`-35` to `45`) | Track gauge deviation; imputed with training median if omitted. Flagged if `abs >= 18 mm`. |
| `alignment_deviation_mm` | Optional | mm (`-60` to `60`) | Lateral alignment deviation; imputed if omitted. Flagged if `abs >= 22 mm`. |
| `cross_level_mm` | Optional | mm (`-50` to `50`) | Cross-level cant deviation; imputed if omitted. Flagged if `abs >= 20 mm`. |
| `twist_mm` | Optional | mm (`-40` to `40`) | Track twist over `twist_base_m`; imputed if omitted. Flagged if `abs >= 16 mm`. |
| `twist_base_m` | Optional | metres (`> 0`) | Measurement chord/base for twist (defaults to `3.0 m` when `twist_mm` is supplied and base omitted). |
| `segment_length_m` | Optional | metres (`> 0`) | Defaults to the segment's reference length (`100.0 m`). |
| `quality_flag` | Optional | String | `OK` or warning; `SENSOR_FAULT`, `INVALID`, `REJECTED`, `CORRUPT` are rejected. |
| `source_label` | Optional | Enum | `Normal`, `Low`, `Moderate`, `High`. Retained for trusted historical provenance; kept out of inference features. |

## 3. Computer Vision Defect Dataset & API (`ml/vision/dataset_analyzer.py`, `backend/app/api/v1/vision.py`)
- **Dataset Directory**: `dataset/Multi-class defects in railway tracks/rail defects detection.yolov8/rail defects detection.v18i.yolov8` (640×640 RGB inspection imagery with YOLO `.txt` normalized bounding boxes).
- **Documented Class Map (`VISION_CLASS_MAP`)**:

| Class ID | Defect Category | Operational Severity |
|---:|---|---|
| `0` | Broken Rail / Weld Fracture | `Critical` |
| `1` | Rail Head Flaking / Gauge Spalling | `Warning` |
| `2` | Minor Surface Pitting | `Warning` |
| `3` | Surface Corrosion / Rust Patch | `Warning` |
| `4` | Rail Joint Gap / Bolt Defect | `Critical` |
| `5` | Missing Fastener / Clip | `Critical` |
| `6` | Rail Head Squat / Shelling | `Critical` |
| `7` | Running-Band Spalling / Wear | `Warning` |
| `8` | Edge Chipping / Battering | `Warning` |
| `9` | Head Check / Longitudinal Groove | `Warning` |

- **API Endpoints**:
  - `GET /api/v1/vision/dataset-metrics`: Returns `vision-v1.0.0` evaluation metrics and split/class distribution.
  - `GET /api/v1/vision/samples`: Lists representative dataset frames with parsed `ground_truth_boxes` (`xPct`, `yPct`, `wPct`, `hPct`).
  - `GET /api/v1/vision/samples/{split}/{filename}`: Streams original JPEG imagery with `Cache-Control: private, max-age=3600`.
  - `POST /api/v1/vision/detect`: Runs `HistGradientBoostingClassifier` (`vision_bundle.joblib`) on an uploaded image or dataset sample, logging an `AuditEvent` linked to `segment_code`.
  - `GET /api/v1/vision/recent-by-segment`: Returns latest persisted visual scan summary per segment for Overview Cockpit & CTRI fusion.

## 4. Maintenance Events, Work Orders & Coverage Provenance
- **Work Orders (`work_orders`)**: Lifecycle `Open -> Assigned -> In Progress -> Closed`. Created via `POST /api/v1/work-orders` (`segment_id`, `title`, `description`, optional `due_date`, optional `assigned_to_id`).
- **Maintenance Events (`maintenance_events`)**: Records `activity_type`, `geometry_changed` (boolean), `completed_at`, `available_at`, and optional `work_order_id`.
- **Maintenance History Coverage (`maintenance_history_coverage`)**: Records `[covered_from, covered_to]` and `known_from`. Any gap outside covered intervals is treated as **unknown history** (disabling 30-day regression target pairing and producing `unavailable_insufficient_history` on forecasts).
- **Post-Inspection Repair Staleness**: If a `geometry_changed = true` event completes after an inspection's `observed_at`, that inspection's pre-repair forecast is marked `stale_repair` until a comparable post-repair inspection is scored.

## 5. Synthetic Demo Provenance & Grading Rule
The seeded geometry dataset (`scripts/generate_demo_data.py`) simulates 18+ monthly observation cycles across 24 segments anchored to `SEED_REFERENCE_DATE`. Labels follow the documented EN-inspired threshold rule in `config/priority_policy.yaml` plus ~4% boundary operational adjustments. Simulated repairs occur when longitudinal deviation exceeds `22.5 mm` in earlier cycles, plus intentional edge cases:
- `CORR-01-DOWN-0400`: recent post-inspection repair demonstrating `stale_repair`.
- `CORR-01-DOWN-1000` & `CORR-01-DOWN-1100`: coverage gap demonstrating `unavailable_insufficient_history` (remaining in High/Low review groups safely).
