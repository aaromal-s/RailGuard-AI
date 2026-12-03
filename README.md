# RailGuard AI — Adaptive Railway Track Integrity, Vision Defect & Predictive Maintenance System

An operational decision-support platform for railway track inspectors, maintenance planners, and administrators. Built with **FastAPI**, **PostgreSQL (SQLAlchemy + Alembic)**, a **durable PostgreSQL scoring worker**, **scikit-learn / statsmodels / SHAP**, and an optimized **React + TypeScript + Vite + Tailwind + Recharts** control-room frontend styled in a **Volcanic Charcoal & Amber Copper Liquid Glass** theme.

## Key Capabilities

1. **Track Geometry Severity Classification (`demo-v1.0.0`)**:
   - Point-in-time supervised classification (`Normal`, `Low`, `Moderate`, `High`) using a tuned `BaggingClassifier` (`98.82%` held-out test accuracy, `1.0000` High recall) with per-segment **SHAP** attributions and human-in-the-loop inspector confirmation/override.
2. **Computer Vision Track Surface Defect Detection (`vision-v1.0.0`)**:
   - Multi-class railway surface & fastening defect detection trained on the YOLOv8 `rail defects detection.v18i.yolov8` dataset (`HistGradientBoostingClassifier`, `77.61%` test accuracy, `88.85%` critical severity recall across 10 track defect classes) with pixel-accurate ROI bounding boxes (`/api/v1/vision/samples`, `/api/v1/vision/detect`).
3. **30-Day Longitudinal Deterioration & Corridor Trends**:
   - Segment-level 30-day longitudinal deviation forecasts (`RidgeRegression`) gated strictly by measurement basis parity, maintenance history coverage, and post-repair staleness (`stale_repair`), paired with corridor panel `ARIMA(1,1,0)` backtesting.
4. **Control-Room Cockpit & Engineering Intelligence**:
   - **3-Mode Interactive Visual Cockpit**:
     - **Track Camera & Exceptions**: Real YOLOv8 inspection frames with dataset bounding boxes (`ROI` & `1.5×` zoom), Cab-Ride Playback (`Play Run 1× / 2×`), `CORR-01` GeoJSON minimap, and a 7-channel interactive hover TRV oscilloscope.
     - **Geospatial Map**: True `segments.json` `LineString` GeoJSON alignment map (`UP` & `DOWN` tracks) with trackbed contours, track/severity filters, `1× / 1.5× / 2×` zoom, live hover GIS inspector, and inline **Quick Work-Order Dispatch Modal**.
     - **Dataset TQI Twin**: Chainage Track Quality Index comparison (`UP` vs `DOWN`), **Tamping Reset ROI** recovery tracking, and 6-month TQI trend curves.
   - **EN 13848-5 Advisories & Risk Fusion**: Automated **Temporary Speed Restriction (TSR)** limits (`110/130 → 80 → 60 → 40 km/h`), **Track Quality Index (TQI)**, **Composite Track Risk Index (CTRI)** fusing geometry + vision signals, notification deep-linking (`?focus_seg=`), and print-ready **Executive Shift Handover PDF Briefs**.
5. **Performance-Optimized Frontend**:
   - Route- and modal-level code splitting via `React.lazy` + `Suspense` (`27.21 kB` main entry chunk), Vite `manualChunks` vendor separation (`vendor-charts`, `vendor-react`, `vendor-icons`), `React.memo` waveform channels, progressive JPEG hero compression (`173 KB`), and cached `/api/v1/vision/samples` image delivery.

## Documentation
- [Data Dictionary & Provenance](docs/data_dictionary.md)
- [Model Card & Syllabus Coverage](docs/model_card.md)

## Cloud Deployment (Render.com Blueprint — 1 Click)

This repository includes a production multi-stage [Dockerfile](Dockerfile) and [render.yaml](render.yaml) Blueprint configuring:
- **Managed PostgreSQL 16** (`railguard-db`, free tier)
- **Unified Web Service** (`railguard-ai`): serves the built React/Vite SPA bundle, FastAPI `/api/v1/*`, `/readyz` healthcheck, trained `demo-v1.0.0` + `vision-v1.0.0` models, bundled `data/vision_samples`, and an embedded background scoring worker (`EMBEDDED_WORKER=true`) on one HTTPS origin.

Deploy directly from GitHub:
1. Open **[Deploy RailGuard AI to Render](https://render.com/deploy?repo=https://github.com/aaromal-s/RailGuard-AI)** (or Render Dashboard → **New +** → **Blueprint** → select `aaromal-s/RailGuard-AI`).
2. Click **Apply** — Render provisions PostgreSQL, builds the container, runs Alembic migrations + demo seeding automatically, and exposes your live HTTPS URL.

## Quick Start (Docker Compose)

1. Copy environment settings:
   - **Windows PowerShell**:
     ```powershell
     Copy-Item .env.example .env
     ```
   - **macOS / Linux**:
     ```bash
     cp .env.example .env
     ```
2. Build and start PostgreSQL, API, Worker, and Frontend (persistent `pgdata` and `model_artifacts` volumes):
   ```bash
   docker compose up --build
   ```
3. Verify health endpoints & open the app:
   - Frontend (same-origin proxy to API): `http://127.0.0.1:5173`
   - API Liveness: `http://127.0.0.1:8000/healthz`
   - API Readiness (DB check): `http://127.0.0.1:8000/readyz`
   - OpenAPI Docs: `http://127.0.0.1:8000/api/v1/docs`

## Non-Docker Local Development (PostgreSQL 16)

1. Ensure PostgreSQL 16 is running on `localhost:5432` with database `rail_track_db`, user `rail_user`, and password `rail_pass` (matching `.env`).
2. Install Python dependencies and frontend packages:
   ```powershell
   python -m venv --system-site-packages .venv
   .\.venv\Scripts\python.exe -m pip install -r requirements.txt
   cd frontend; npm install; cd ..
   ```
3. Generate sample data, train tabular + vision model bundles, migrate PostgreSQL, and seed demo records (idempotent):
   ```powershell
   .\.venv\Scripts\python.exe -m scripts.generate_demo_data
   .\.venv\Scripts\python.exe -m scripts.bootstrap_training
   .\.venv\Scripts\python.exe -m ml.vision.train_vision
   .\.venv\Scripts\python.exe -m alembic -c backend/alembic.ini upgrade head
   .\.venv\Scripts\python.exe -m scripts.seed_db
   ```
4. Start API, Scoring Worker, and Frontend dev server in separate terminals:
   ```powershell
   # Terminal 1: FastAPI
   .\.venv\Scripts\python.exe -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000

   # Terminal 2: Durable PostgreSQL scoring worker
   .\.venv\Scripts\python.exe -m backend.app.worker

   # Terminal 3: Vite React frontend (proxies /api -> 127.0.0.1:8000)
   cd frontend; npm run dev -- --host 127.0.0.1 --port 5173
   ```
5. Open `http://127.0.0.1:5173`.

## Demo Credentials (`DEMO_MODE=true`)
| Role | Email | Password | Capabilities |
|---|---|---|---|
| Inspector | `inspector@railtrack.demo` | `RailDemo!2026` | Upload CSVs/images, run Vision AI detection, confirm/correct severity grades |
| Planner | `planner@railtrack.demo` | `RailDemo!2026` | Filter priority queue, dispatch/assign/close work orders |
| Administrator | `admin@railtrack.demo` | `RailDemo!2026` | Manage users, audit logs, retrain & activate/rollback models |

## Running Tests & Builds
- **Python unit, PostgreSQL integration & Vision tests (`9 passed`)**:
  ```powershell
  .\.venv\Scripts\python.exe -m pytest -v
  ```
- **Frontend TypeScript strict check & chunk-split production bundle**:
  ```powershell
  cd frontend; npx tsc --noEmit --strict; npm run build
  ```
- **Browser E2E tests (Playwright)**:
  ```powershell
  cd frontend; npx playwright test --reporter=list
  ```

## Backup & Container Deployment Guide
- **Database backup**:
  ```bash
  docker compose exec postgres pg_dump -U rail_user rail_track_db > backup_$(date +%F).sql
  ```
- **Database restore**:
  ```bash
  cat backup_2026-12-01.sql | docker compose exec -T postgres psql -U rail_user rail_track_db
  ```
- **Production hardening**: Set `APP_ENV=production`, `DEMO_MODE=false`, `COOKIE_SECURE=true`, generate a strong `SECRET_KEY`, place TLS termination in front of the `frontend` Nginx container, and mount persistent storage for `pgdata` and `model_artifacts`.
