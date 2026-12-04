# RailGuard AI

RailGuard AI helps railway inspectors and maintenance planners answer three questions about a track segment: **What condition is it in today? How might it change over the next 30 days? Which segments should the team review first?**

The platform combines track geometry measurements, inspection images, maintenance history, and explainable machine learning in a single workspace. Inspectors can review the evidence behind a severity prediction, planners can turn a reviewed finding into a work order, and administrators can trace decisions back to the model version that produced them.

[Live demo](https://railguard-ai-sby9.onrender.com) · [Model card](docs/model_card.md) · [Data dictionary](docs/data_dictionary.md) · [Deploy to Render](https://render.com/deploy?repo=https://github.com/aaromal-s/RailGuard-AI)

## Explore the demo

Open the live application and select **Inspector**, **Planner**, or **Administrator** on the sign-in screen. Each role opens a different part of the inspection-to-maintenance workflow.

| Role | What to try |
|---|---|
| **Inspector** | Upload a geometry CSV, inspect a railway image, open a segment’s measurement history, and confirm or correct its predicted grade. |
| **Planner** | Filter the maintenance queue, compare segments with similar severity, and create, assign, or close a work order. |
| **Administrator** | Inspect model evaluations, manage users, review audit events, and activate a registered model version. |

For a walkthrough, open **`CORR-01-DOWN-0700`**. In the seeded demo, its observed longitudinal deviation is **16.20 mm** and its 30-day forecast is **18.49 mm**. The predicted increase of **2.29 mm** helps explain its maintenance priority. Then open **`CORR-01-DOWN-0400`** to see how a recorded repair marks an earlier forecast as stale.

The geometry records represent a **synthetic academic corridor**. The vision module uses a separate annotated railway-image dataset. The dashboard’s engineering indicators and speed advisories support demonstration and human review. Operational railway decisions require independent field validation and authorized engineering judgment.

## Core capabilities

### Track inspections and severity assessment

- Import CSV inspections with column mapping, validation feedback, duplicate handling, and downloadable error reports.
- Classify each inspection as **Normal**, **Low**, **Moderate**, or **High** using a tuned ensemble of decision trees.
- Review class probabilities and local **SHAP explanations** showing which measurements influenced a particular prediction.
- Record an inspector’s confirmation or correction alongside the model output. The interface displays model confidence and engineering certainty separately.

### Visual defect inspection

- Analyze an uploaded railway image or explore the bundled inspection samples.
- Classify candidate regions into surface and fastening defect categories using a **Histogram Gradient Boosting Classifier**.
- Inspect predicted bounding boxes, categories, and confidence scores. Bundled samples also expose their original annotation boxes for comparison.
- Link a visual scan to a track segment so its findings are available during subsequent review.

### Deterioration forecasts and maintenance planning

- Forecast a segment’s peak longitudinal-level deviation approximately **30 days ahead** using **Ridge regression**.
- Check measurement compatibility and maintenance-history coverage before presenting a forecast. A geometry-changing repair marks the pre-repair forecast as stale.
- Forecast the **monthly corridor median** with **ARIMA**, alongside a historical backtest and forecast intervals.
- Rank maintenance candidates by effective severity, forecast availability, predicted worsening, and traffic exposure. A separate verification priority identifies assessments awaiting inspector review.

### Control-room workspace

| View | What it shows |
|---|---|
| **Track Camera & Exceptions** | Inspection frames, annotation overlays, playback controls, and illustrative track-recording waveforms. |
| **Geospatial Map** | The demo corridor’s GeoJSON alignment, UP and DOWN tracks, segment filters, and work-order dispatch. |
| **Track Quality Index** | Condition by chainage, comparisons between tracks, and trends around recorded maintenance. |
| **Shift Handover** | A print-ready brief covering priority segments, outstanding issues, and advisory indicators. The browser’s print dialog supports PDF export. |

The React interface uses a charcoal-and-copper theme, lazy-loaded routes and modals, separate chart and vendor bundles, and cached sample imagery.

## Models, data, and evaluation

| Task | Selected model | Evaluation population | Recorded result |
|---|---|---|---|
| Current geometry severity | `BaggingClassifier` with 25 decision trees | 85 chronologically held-out synthetic inspections | **98.82% accuracy**, **0.9655 macro-F1**, **54/54 High cases identified** |
| 30-day segment forecast | Ridge regression | 55 eligible held-out inspection pairs | **3.2423 mm MAE**, **3.8272 mm RMSE** |
| Monthly corridor forecast | `ARIMA(1,1,0)` | Six rolling one-month-ahead forecasts | **0.9058 mm MAE**, compared with **1.5311 mm** for a trailing three-month average |
| Visual defect classification | `HistGradientBoostingClassifier` | 1,492 held-out annotated image patches | **77.61% accuracy**, **0.7390 macro-F1**, **88.85% grouped Critical recall** |

### How to interpret the results

**Geometry severity.** The dataset contains 457 synthetic inspections across 24 segments of 100 metres each. Training and validation used 372 earlier inspections. The remaining 85 formed the final test. The classifier made one error, grading a Low inspection as Normal. The deterministic grading rule matched all 85 test labels, consistent with the simulator’s rule-based label generation.

**Segment deterioration.** Training pairs use a comparable follow-up visit between 23 and 37 days after the original inspection. Ridge had the lowest validation error. On the final test, carrying the last reading forward achieved **1.6562 mm MAE**, outperforming Ridge. Both results are reported so readers can judge the forecast against a practical baseline.

**Vision.** The dataset audit counted **7,697 images** and **35,549 annotated boxes** across ten project-mapped defect categories. Nine categories appeared in the held-out test. Broken rail/weld fracture had zero held-out examples. The reported accuracy measures classification inside annotated crops. Whole-image localization performance remains unevaluated. The project uses **YOLO-format annotations** and a **scikit-learn classifier**.

**Maintenance priority.** With six review slots per month across four historical review periods, the full ranking policy and a severity-only policy each captured **24 of 62** High-or-Moderate cases. The replay demonstrates how queue capacity affects coverage.

[Geometry and forecasting evaluation](artifacts/demo-v1.0.0/evaluation_metrics.json) · [Vision evaluation](artifacts/vision-v1.0.0/vision_metrics.json)

## System architecture

| Layer | Implementation | Responsibility |
|---|---|---|
| **Frontend** | React, TypeScript, Vite, Tailwind CSS, Recharts | Inspection workflows, maps, trend charts, model explanations, and reports |
| **API** | FastAPI | Session handling, role-based access, imports, reviews, vision scoring, and work orders |
| **Persistence** | PostgreSQL, SQLAlchemy, Alembic | Inspection history, maintenance events, scoring jobs, model versions, and audit records |
| **Scoring worker** | Python with a PostgreSQL-backed queue | Claims inspection jobs, computes predictions and explanations, and retries eligible failed jobs |
| **Machine learning** | scikit-learn, statsmodels, SHAP, pandas, NumPy, Pillow | Feature engineering, classification, regression, time-series forecasting, and visual feature extraction |

Geometry imports use a two-step workflow. The API validates an upload before the user commits it. Committing eligible records queues the inspections for background scoring. Image uploads use a separate vision endpoint, and the resulting scan summary can be linked to the same segment.

## Quick start with Docker Compose

Docker Compose runs PostgreSQL, FastAPI, the scoring worker, and the frontend. Run the following commands from the repository root.

### 1. Clone the repository

```bash
git clone https://github.com/aaromal-s/RailGuard-AI.git
cd RailGuard-AI
```

### 2. Create the environment file

**macOS or Linux**

```bash
cp .env.example .env
```

**Windows PowerShell**

```powershell
Copy-Item .env.example .env
```

### 3. Start the application

```bash
docker compose up --build -d
docker compose logs -f api worker
```

The API startup command applies database migrations and seeds the demo. PostgreSQL data and model artifacts use named volumes.

| Service | Local address |
|---|---|
| Web application | http://127.0.0.1:5173 |
| Interactive API documentation | http://127.0.0.1:8000/api/v1/docs |
| API liveness | http://127.0.0.1:8000/healthz |
| Database readiness | http://127.0.0.1:8000/readyz |

If the API logs report a model-loading error after a Python or scikit-learn version change, rebuild the geometry model bundle inside the Compose environment and restart the scoring services.

```bash
docker compose run --rm --no-deps api python -m scripts.bootstrap_training
docker compose restart api worker
```

### Demo accounts

The sign-in screen provides one-click role entry in demo mode. For a local seeded installation, the following accounts also support email and password sign-in.

| Role | Email |
|---|---|
| Inspector | `inspector@railtrack.demo` |
| Planner | `planner@railtrack.demo` |
| Administrator | `admin@railtrack.demo` |

All three seeded demo accounts use `RailDemo!2026`. These credentials are intended for the demonstration environment.

## Local development without Docker

The container build uses **Python 3.12** and **Node.js 22**. For a native setup, start PostgreSQL 16, create the database and user configured in `.env`, and run the following from the repository root.

### Install dependencies

```bash
python -m venv .venv
```

Activate the environment with `source .venv/bin/activate` on macOS or Linux, or `.\.venv\Scripts\Activate.ps1` in Windows PowerShell.

```bash
python -m pip install -r requirements.txt
npm --prefix frontend ci
```

### Prepare the models and database

```bash
python -m scripts.bootstrap_training
python -m alembic -c backend/alembic.ini upgrade head
python -m scripts.seed_db
```

The repository includes the sample geometry records used by the bootstrap trainer. To regenerate the synthetic inputs, run `python -m scripts.generate_demo_data` before training.

### Start the services

Use three terminals. Activate the Python virtual environment in the API and worker terminals.

| Terminal | Command |
|---|---|
| API | `python -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000` |
| Scoring worker | `python -m backend.app.worker` |
| Frontend | `npm --prefix frontend run dev` |

### Optional full vision retraining

The standard demo includes a saved vision bundle and sample images. Reproducing the full vision training run requires the original dataset with its `train`, `valid`, and `test` splits. The trainer expects this path relative to the repository root:

```text
dataset/Multi-class defects in railway tracks/rail defects detection.yolov8/rail defects detection.v18i.yolov8/
```

Once the complete dataset is available, run:

```bash
python -m ml.vision.train_vision
```

The published vision metrics describe the original full-dataset training run. The loader also supports a smaller compatibility fallback using the bundled samples.

## Deploy to Render

The repository includes a multi-stage Dockerfile and a Render Blueprint. The Blueprint provisions a managed PostgreSQL database and a web service that serves the React frontend and FastAPI under one HTTPS origin. The scoring worker runs inside the web service with `EMBEDDED_WORKER=true`.

1. Open [Deploy RailGuard AI to Render](https://render.com/deploy?repo=https://github.com/aaromal-s/RailGuard-AI).
2. Review the database and web service settings, then apply the Blueprint.
3. After deployment, visit `/readyz` to confirm database connectivity and open the service URL to enter the demo.

The supplied Blueprint enables demo access, and the startup process seeds demonstration accounts. For a private installation, use dedicated account provisioning, a separate database, a generated secret key, HTTPS, and secure cookies.

[Render Blueprint](render.yaml) · [Deployment Dockerfile](Dockerfile)

## API reference

The interactive OpenAPI documentation is available at `/api/v1/docs`. Representative endpoints are listed below.

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/v1/inspection-imports/template` | Download the canonical inspection CSV template |
| `POST` | `/api/v1/inspection-imports` | Upload a CSV for validation |
| `POST` | `/api/v1/inspection-imports/{import_id}/commit` | Commit a validated import |
| `GET` | `/api/v1/segments/{segment_id}/history` | Retrieve a segment’s inspection history |
| `POST` | `/api/v1/inspections/{inspection_id}/reviews` | Record an inspector’s severity review |
| `GET` | `/api/v1/vision/samples` | List bundled image samples |
| `POST` | `/api/v1/vision/detect` | Analyze an image or dataset sample |
| `GET` | `/api/v1/maintenance/queue` | Retrieve ranked maintenance candidates |
| `POST` | `/api/v1/work-orders` | Create a maintenance work order |
| `GET` | `/api/v1/models/active/metrics` | Read the active geometry model’s evaluation |

## Tests and builds

**Backend and ML tests** cover point-in-time features, API workflows, role-based permissions, and vision integration. The pytest fixtures recreate tables in the configured test database. Use a dedicated PostgreSQL database such as `rail_track_test_db`, and set `TEST_DATABASE_URL` if its connection details differ from the defaults.

```bash
python -m pytest -v
```

**Frontend production build**

```bash
npm --prefix frontend ci
npm --prefix frontend run build
```

**Browser end-to-end tests** exercise the workflow from sign-in through inspection, predictions, maintenance, and analytics. Start a seeded local application first. The default test URL is `http://127.0.0.1:5173`.

```bash
cd frontend
npx playwright install chromium
npm run test:e2e
```

The Playwright configuration selects Microsoft Edge by default on Windows. Set `PLAYWRIGHT_CHANNEL=chromium` to use the installed Chromium browser there.

[CI workflow](.github/workflows/ci.yml) · [Backend and ML tests](tests/) · [Browser workflow test](frontend/e2e/workflow.spec.ts)

## Database backup and restore

For a Compose installation using the default database and user, create a PostgreSQL archive and copy it to the host:

```bash
docker compose exec -T postgres pg_dump -U rail_user -d rail_track_db -Fc -f /tmp/railguard.dump
docker compose cp postgres:/tmp/railguard.dump ./railguard.dump
```

To verify the backup, restore it into a new, empty database:

```bash
docker compose cp ./railguard.dump postgres:/tmp/railguard-restore.dump
docker compose exec -T postgres createdb -U rail_user rail_track_restore
docker compose exec -T postgres pg_restore -U rail_user -d rail_track_restore --no-owner --exit-on-error /tmp/railguard-restore.dump
```

The archive covers PostgreSQL records. Versioned ML bundles live in the separate `model_artifacts` volume.

## Repository guide

| Path | Contents |
|---|---|
| [`backend/`](backend/) | FastAPI application, database models, migrations, scoring worker, and operational services |
| [`frontend/`](frontend/) | React application, control-room components, charts, and browser tests |
| [`ml/`](ml/) | Feature engineering, training, evaluation, inference, SHAP explanations, and vision processing |
| [`artifacts/`](artifacts/) | Versioned model bundles, manifests, plots, and evaluation reports |
| [`config/`](config/) | Inspection data contract and maintenance priority policy |
| [`data/sample/`](data/sample/) | Demo corridor, geometry records, CSV templates, and import examples |
| [`data/vision_samples/`](data/vision_samples/) | Bundled railway images and annotations for the demo |
| [`scripts/`](scripts/) | Data generation, model bootstrapping, database seeding, and deployment startup |
| [`docs/`](docs/) | Data provenance, field definitions, model methodology, and syllabus coverage |
