# AI-Based Adaptive Railway Track Defect Severity Assessment and Predictive Maintenance Prioritization System

An academic decision-support platform for railway track inspectors, maintenance planners, and administrators. Built with **FastAPI**, **PostgreSQL (SQLAlchemy + Alembic)**, a **durable PostgreSQL scoring worker**, **scikit-learn / statsmodels / SHAP**, and **React + TypeScript + Vite + Tailwind + Recharts**.

## Key Capabilities
1. **Current Severity**: Point-in-time supervised classification (`Normal`, `Low`, `Moderate`, `High`) with local SHAP feature attributions and human-in-the-loop inspector verification/correction.
2. **Future Condition**: 30-day longitudinal-level deviation forecast (mm) gated by measurement basis, segment length, maintenance history coverage, and post-inspection repair staleness.
3. **Maintenance Priority**: Transparent severity-first ranking policy (`High > Moderate > Low > Normal`, then fresh forecasted worsening descending, traffic exposure descending, segment ID ascending) linked to `Open -> Assigned -> In Progress -> Closed` work orders.
4. **Corridor Trend**: Monthly comparable corridor median panel tracking coverage and rolling-origin `ARIMA` vs `TrailingMovingAverage` backtesting.

## Documentation
- [Data Dictionary & Provenance](docs/data_dictionary.md)
- [Model Card & Syllabus Coverage](docs/model_card.md)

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
   - Frontend (same-origin proxy to API): `http://localhost:5173`
   - API Liveness: `http://localhost:8000/healthz`
   - API Readiness (DB check): `http://localhost:8000/readyz`
   - OpenAPI Docs: `http://localhost:8000/api/v1/docs`

## Non-Docker Local Development (PostgreSQL 16)

1. Ensure PostgreSQL 16 is running on `localhost:5432` with database `rail_track_db`, user `rail_user`, and password `rail_pass` (matching `.env`).
2. Install Python dependencies and frontend packages:
   ```powershell
   python -m venv --system-site-packages .venv
   .\.venv\Scripts\python.exe -m pip install -r requirements.txt
   cd frontend; npm install; cd ..
   ```
   *(On macOS/Linux, activate `.venv/bin/activate` and run `pip install -r requirements.txt`.)*
3. Generate sample data, train baseline model bundle, migrate PostgreSQL, and seed demo records (idempotent):
   ```powershell
   .\.venv\Scripts\python.exe -m scripts.generate_demo_data
   .\.venv\Scripts\python.exe -m scripts.bootstrap_training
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
   cd frontend; npm run dev
   ```
5. Open `http://localhost:5173`.

## Demo Credentials (`DEMO_MODE=true`)
| Role | Email | Password | Capabilities |
|---|---|---|---|
| Inspector | `inspector@railtrack.demo` | `RailDemo!2026` | Upload CSVs, commit batches, confirm/correct severity grades |
| Planner | `planner@railtrack.demo` | `RailDemo!2026` | Filter priority queue, create/assign/close work orders |
| Administrator | `admin@railtrack.demo` | `RailDemo!2026` | Manage users, audit logs, retrain & activate/rollback models |

## Running Tests & Builds
- **Python unit & PostgreSQL integration tests**:
  ```powershell
  .\.venv\Scripts\python.exe -m pytest -v
  ```
- **Frontend TypeScript & production bundle**:
  ```powershell
  cd frontend; npm run build
  ```
- **Browser E2E tests (Playwright)**:
  ```powershell
  cd frontend; npx playwright test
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
