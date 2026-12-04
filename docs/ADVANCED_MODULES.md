# Assessments 05–08: Python Processing, FastAPI Analytics, Realtime Queues & Third-Party Integrations

---

## 1. Assessment 05 – Reusable Python Streaming Processor (`packages/py-processor`)

- **Purpose**: Stream large task-activity `.csv` and `.ndjson` exports line by line, compute productivity & cycle-time metrics, flag overdue work relative to `--as-of`, quarantine or reject invalid rows, and emit JSON/CSV reports in bounded memory (`O(unique_projects + unique_members)`).
- **Modules**:
  - `src/worksphere_processor/models.py`: `TaskActivityEvent`, `ProjectMetrics`, `MemberMetrics`, `ProcessingReport`, `InputValidationError`, `ProcessingError` (no stack trace or secret exposure).
  - `src/worksphere_processor/streaming.py`: `stream_csv_events`, `stream_ndjson_events`, `process_event_stream`, `process_export_file`.
  - `src/worksphere_processor/reporters.py`: `write_json_report`, `write_csv_summary_report`.
  - `src/worksphere_processor/cli.py`: CLI entry point (`python -m worksphere_processor`).
- **Setup & Run**:
  ```powershell
  $env:PYTHONPATH="packages\py-processor\src"
  .venv\Scripts\python.exe -m worksphere_processor --input packages\py-processor\samples\sample_task_activity.csv --as-of 2026-12-04 --json-out tmp-report.json --csv-out tmp-summary.csv --overdue-out tmp-overdue.csv
  .venv\Scripts\python.exe -m pytest packages\py-processor\tests -v
  .venv\Scripts\python.exe packages\py-processor\benchmark.py
  ```
- **Observed Benchmark**: `25,000` CSV rows (`3.279 MB`) streamed in `2.80s` with `0.702 MB` peak Python heap (`tracemalloc`).

---

## 2. Assessment 06 – Standalone FastAPI Analytics Service (`services/analytics`)

- **Purpose**: Independently deployable FastAPI microservice computing project health (`on_track`, `at_risk`, `critical`), team workload load levels (`balanced`, `high`, `overloaded`), task cycle time percentiles (`avg`, `median`, `p90`), and delivery velocity.
- **Security & Validation**:
  - Pydantic v2 schema validation (`422 VALIDATION_ERROR` with field-level details).
  - Constant-time `X-Service-Key` verification or HS256 Bearer JWT verification (`401`) + caller `X-Tenant-Id` / claim `organizationId` enforcement (`403 TENANT_MISMATCH`).
  - Safe global exception handlers (`AnalyticsApiError`, generic `500 INTERNAL_ANALYTICS_ERROR` with zero tracebacks/credentials).
- **Setup & Run**:
  ```powershell
  $env:PYTHONPATH="services\analytics"
  .venv\Scripts\python.exe -m uvicorn app.main:app --port 8001
  .venv\Scripts\python.exe -m pytest services\analytics\tests -v
  .venv\Scripts\python.exe services\analytics\benchmark.py
  ```
- **Express Bridge**: `GET /api/v1/analytics/summary` forwards tenant datasets to `ANALYTICS_SERVICE_URL` (`http://127.0.0.1:8001`) with a deterministic local fallback when the standalone service is offline, and `GET /api/v1/analytics/export.csv` exports CSV matching Assessment 05's streaming input schema.

---

## 3. Assessment 07 – Real-Time SSE & Background Job Queues (`apps/api`)

- **Real-Time SSE (`GET /api/v1/realtime/stream`)**:
  - Tenant-scoped `EventEmitter` channel keyed by `organizationId`. Any project, task, milestone, comment, attachment, team, or subscription mutation triggers live `workspace.event` pushes to signed-in users of that same organization only.
  - `RoleShell` subscribes via browser `EventSource` and refreshes views automatically.
- **Transactional Job Queue (`apps/api/src/services/queueService.ts`, `/api/v1/jobs`)**:
  - Supports `notification.dispatch`, `reminder.overdue`, `analytics.snapshot`, `webhook.deliver`, and `email.send`.
  - **Idempotency**: Optional `idempotencyKey` (`UNIQUE` in `background_jobs`) returns the existing job cleanly (`deduplicated: true`) instead of duplicating work.
  - **Concurrency-Safe Leases**: Workers claim pending rows inside `withTransaction` via conditional `UPDATE ... WHERE id = ? AND status = 'pending' AND available_at <= ?`.
  - **Exponential Retries & Dead-Letter Queue (DLQ)**: Failed handlers increment `attempts`; when `attempts < max_attempts` they back off exponentially (`2^(attempts-1) * 5s`); once `attempts >= max_attempts` they move cleanly to `status = 'dead_letter'`. Owners/Managers can manually re-queue within their tenant (`POST /api/v1/jobs/:jobId/retry`).
  - **Worker Restart Recovery**: `recoverStaleProcessingJobs` (`POST /api/v1/jobs/recover`) atomically reclaims orphaned `processing` leases older than the cutoff back to `pending` (or `dead_letter` if attempts exhausted).

---

## 4. Assessment 08 – Third-Party Integrations & Webhooks (`apps/api/src/services/integrationsService.ts`)

- **Email Provider (`POST /api/v1/integrations/emails`)**: Sandbox transactional email adapter persisting delivery receipts to `outbound_emails` without exposing provider keys.
- **Object Storage Presigner (`POST /api/v1/integrations/storage/presign`)**: Issues tenant-validated, HMAC-signed expiring upload/download URLs (`storageKey`, `expiresAt`, `sig`).
- **Calendar Feed (`GET /api/v1/integrations/calendar.ics`)**: Generates RFC 5545 iCalendar `VEVENT` entries for all tasks and milestones inside the signed-in tenant.
- **Outbound Webhooks (`POST/DELETE /api/v1/integrations/webhooks`)**: Stores SHA-256 hashed signing secrets, reveals plaintext `signingSecret` once on creation, and masks subsequent listings (`secretLast4`).
- **Inbound Billing Webhook & Sandbox Subscriptions (`POST /api/v1/integrations/webhooks/billing`, `/billing/checkout`)**:
  - Constant-time HMAC-SHA256 verification (`X-WorkSphere-Signature: t=<unix>,v1=<hex>`) rejecting stale timestamps (`> 300s`) or invalid signatures (`401`).
  - Deduplicates event IDs atomically via `PRIMARY KEY (provider, event_id)` on `webhook_events` (`INSERT OR IGNORE`) inside `withTransaction`, preventing double plan upgrades or duplicate audit/notification side effects.

---

## 5. Unified Operations UI (`/operations`)

Signed-in organization members access **Analytics & Ops** (`/operations`) from the sidebar for delivery metrics, CSV export, background queue & DLQ controls, notifications, iCal download, email outbox, webhook endpoints, and subscription checkout.
