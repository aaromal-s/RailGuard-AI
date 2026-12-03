# Stage 1: Build optimized React + Vite frontend bundle
FROM node:22-alpine AS frontend-builder

WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json* ./
RUN npm ci || npm install
COPY frontend ./
RUN npm run build

# Stage 2: Python API + ML + Embedded Scoring Worker + Built SPA
FROM python:3.12-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app \
    ARTIFACTS_DIR=/app/artifacts \
    SAMPLE_DATA_DIR=/app/data/sample \
    MPLBACKEND=Agg \
    OMP_NUM_THREADS=1 \
    OPENBLAS_NUM_THREADS=1 \
    MKL_NUM_THREADS=1 \
    NUMEXPR_NUM_THREADS=1

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    libpq-dev \
    curl \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY pyproject.toml .
COPY config ./config
COPY ml ./ml
COPY backend ./backend
COPY scripts ./scripts
COPY data ./data
COPY artifacts ./artifacts
COPY --from=frontend-builder /app/frontend/dist ./frontend/dist

# Ensure model pickles match exact container Python/NumPy/scikit-learn ABI and verify FastAPI import
RUN python -m scripts.bootstrap_training && \
    python -c "from ml.vision.train_vision import load_vision_bundle; load_vision_bundle('/app/artifacts/vision-v1.0.0/vision_bundle.joblib')" && \
    python -c "from backend.app.main import app; print('FastAPI schema import OK')"

EXPOSE 8000

CMD ["python", "-m", "scripts.start_render"]
