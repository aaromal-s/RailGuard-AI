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
    SAMPLE_DATA_DIR=/app/data/sample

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

EXPOSE 8000

CMD ["sh", "-c", "python -m alembic -c backend/alembic.ini upgrade head && python -m scripts.seed_db && uvicorn backend.app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
