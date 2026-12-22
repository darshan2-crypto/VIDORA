# syntax=docker/dockerfile:1
# VIDORA Open-Source All-in-One Container (React/Vite + FastAPI + Icarus Verilog)
# Works out of the box on Hugging Face Spaces (Docker SDK, port 7860),
# Coolify, Dokploy, CapRover, Render, Railway, or standalone Docker.

FROM node:22-alpine AS frontend-builder

WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./

ARG VITE_API_BASE_URL=""
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}
RUN npm run build

FROM python:3.12-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends iverilog ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && useradd -m -u 1000 -g 0 vidora

WORKDIR /app

COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir --default-timeout=120 --retries 5 -r ./backend/requirements.txt

COPY backend/app ./backend/app
COPY backend/alembic.ini ./backend/alembic.ini
COPY content ./content
COPY database ./database
COPY scripts/docker-entrypoint.sh ./scripts/docker-entrypoint.sh
COPY --from=frontend-builder /app/frontend/dist ./frontend-dist

RUN sed -i 's/\r$//' ./scripts/docker-entrypoint.sh \
    && chmod +x ./scripts/docker-entrypoint.sh \
    && mkdir -p /app/data/storage /app/storage /app/backend/storage \
    && chown -R 1000:0 /app \
    && chmod -R g+rwX,a+rwX /app/data /app/storage /app/backend/storage

ENV APP_ENV=production \
    PORT=7860 \
    PYTHONPATH=/app/backend \
    SIMULATOR_MODE=native \
    IVERILOG_PATH=iverilog \
    VVP_PATH=vvp \
    REMOTE_ACCESS_GATE_ENABLED=false \
    SERVE_FRONTEND_DIST=true \
    FRONTEND_DIST_DIR=/app/frontend-dist \
    ALLOW_LOCAL_DEV_MODE=true

USER 1000
EXPOSE 7860

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD python -c "import os, urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\", \"7860\")}/api/health')"

ENTRYPOINT ["/app/scripts/docker-entrypoint.sh"]
