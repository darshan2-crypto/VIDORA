FROM python:3.12-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends iverilog \
    && rm -rf /var/lib/apt/lists/* \
    && useradd -m -u 10001 appuser

WORKDIR /app/backend

COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir --default-timeout=120 --retries 5 -r requirements.txt

COPY backend/app ./app
COPY backend/alembic.ini ./alembic.ini
COPY content /app/content
COPY database /app/database

RUN mkdir -p /app/storage /app/backend/storage \
    && chmod 775 /app/storage /app/backend/storage \
    && chown -R appuser:appuser /app

USER appuser

ENV PYTHONPATH=/app/backend
EXPOSE 8000

CMD ["sh", "-c", "alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
