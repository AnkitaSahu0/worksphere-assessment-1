# Assessment 14 – Production Deployment, Backups, Restore & Monitoring

## 1. Topology, Domains & HTTPS Reverse Proxy
- **Domains**:
  - `https://app.worksphere.example.com` (Next.js frontend)
  - `https://app.worksphere.example.com/api/v1` (Express API + SSE)
- **Reverse Proxy ([worksphere.conf](file:///e:/Assessment-1/deploy/nginx/worksphere.conf))**:
  - Forces HTTP `80` → HTTPS `443` redirect (`301`).
  - Terminates TLS `1.2`/`1.3` with HSTS (`max-age=31536000; includeSubDomains`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`.
  - Applies IP rate limiting (`10r/m`) to `/api/v1/auth/login` and disables proxy buffering (`proxy_buffering off`) on `/api/v1/realtime/stream` for real-time SSE.
- **Restricted Database & Service Access ([docker-compose.prod.yml](file:///e:/Assessment-1/docker-compose.prod.yml))**:
  - PostgreSQL (`5432`), Redis (`6379`), FastAPI (`8001`), and Background Worker stay strictly inside `worksphere_internal` (`internal: true`) with zero host port bindings.
  - Only Nginx (`80`/`443`) binds to host ports.

## 2. Secrets Management
- Runtime boots with `STRICT_ENV_VALIDATION=true` (enforced in [server.ts](file:///e:/Assessment-1/apps/api/src/server.ts) & [worker.ts](file:///e:/Assessment-1/apps/api/src/worker.ts)).
- Non-secret templates live in [.env.production.example](file:///e:/Assessment-1/.env.production.example); real secrets are injected at runtime via CI/CD Environment Secrets or external Vault.

## 3. Backups & Verified Restore
- Automated checksummed backup and integrity-verified restore live in [backupService.ts](file:///e:/Assessment-1/apps/api/src/services/backupService.ts):
  1. `createVerifiedBackup(dbPath, backupDir)` validates `PRAGMA integrity_check === 'ok'`, copies snapshot + records SHA-256 checksum & table row counts into `.json` manifest.
  2. `verifyAndRestoreBackup(backupFile, targetPath)` verifies SHA-256 digest (`BACKUP_CHECKSUM_MISMATCH` on tampering), checks SQLite `PRAGMA integrity_check`, restores atomically, and compares row counts.

## 4. Health Checks, Logging & Monitoring
- **Probes**: `GET /api/v1/health` (liveness) & `GET /api/v1/ready` (DB readiness `200`/`503`).
- **Telemetry**: `GET /api/v1/metrics` (JSON or `?format=prometheus` exposing `worksphere_uptime_seconds`, `worksphere_process_resident_memory_bytes`, `worksphere_http_requests_total`, `worksphere_http_server_errors_total`, `worksphere_realtime_subscribers`, and `worksphere_jobs_dead_letter`).
- **Logs**: Structured JSON logs with `X-Request-Id` correlation and Docker `json-file` log rotation (`10m × 5`).
