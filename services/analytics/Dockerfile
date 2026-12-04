# Multi-stage build for WorkSphere FastAPI Analytics Service (Assessment 09)
FROM python:3.12-slim AS builder
WORKDIR /build

RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

COPY services/analytics/pyproject.toml ./
RUN pip install --no-cache-dir fastapi pydantic uvicorn

FROM python:3.12-slim AS runner
WORKDIR /app

RUN groupadd -r analytics --gid 1001 && useradd -r -g analytics --uid 1001 analytics

COPY --from=builder /opt/venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH" \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    ANALYTICS_PORT=8001

COPY services/analytics/app ./app
RUN chown -R analytics:analytics /app
USER analytics

EXPOSE 8001
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8001/health', timeout=3)"

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8001"]
