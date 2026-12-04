# Assessment 15 – System Architecture, Data Flows & Incident Response RCA

## 1. System Architecture & Data-Flow Diagrams

### Container & Network Architecture
```mermaid
flowchart LR
  User["Browser / API Client"] -->|HTTPS 443| Proxy["Nginx TLS Reverse Proxy (worksphere_edge)"]
  Proxy -->|HTTP 3000| Web["Next.js 15 App Router"]
  Proxy -->|HTTP 4000| Api["Express REST API & SSE"]
  Web -->|INTERNAL_API_URL| Api

  subgraph Internal["worksphere_internal (Isolated Internal Network)"]
    Api --> DB["PostgreSQL 16 / SQLite WAL"]
    Api --> Redis["Redis 7"]
    Api -->|X-Service-Key + X-Tenant-Id| Analytics["FastAPI Analytics Service"]
    Worker["Background Queue Worker"] --> DB
    Worker --> Redis
  end
```

### Concurrent Task Update, Idempotent Queue & Realtime Data Flow
```mermaid
sequenceDiagram
  participant U1 as User A (Owner)
  participant U2 as User B (PM)
  participant API as Express API
  participant DB as PostgreSQL / SQLite
  participant SSE as Tenant SSE Channel
  participant Q as Background Worker

  U1->>API: PATCH /tasks/:id (expectedVersion: 1)
  U2->>API: PATCH /tasks/:id (expectedVersion: 1)
  API->>DB: UPDATE tasks SET version = 2 WHERE id = ? AND version = 1
  DB-->>API: changes = 1 (User A wins)
  API->>DB: INSERT activity_events + enqueue job (idempotency_key)
  API-->>SSE: Emit workspace.event (org-scoped)
  API-->>U1: 200 OK (version: 2)

  API->>DB: UPDATE tasks SET version = 2 WHERE id = ? AND version = 1
  DB-->>API: changes = 0 (User B stale)
  API-->>U2: 409 CONCURRENCY_CONFLICT

  Q->>DB: Atomic lease claim (status = 'pending')
  Q->>DB: Deliver notification once (deduplicated by idempotency_key)
```

---

## 2. Incident Drill Scenarios & Root-Cause Analysis (RCA)

All 6 drills are codified as automated executable tests in [incident-drills.test.ts](file:///e:/Assessment-1/apps/api/src/__tests__/incident-drills.test.ts):

| # | Incident Scenario | Detection Signal | Automated Guard & Containment | Recovery Procedure |
| --- | --- | --- | --- | --- |
| **1** | **Database latency / unreachable DB** | `/api/v1/ready` returns `503 SERVICE_UNAVAILABLE` (or error without stack trace) | `errorHandler` catches failures and redacts internal SQL paths/credentials | Inspect DB volume/connection pool, run `verifyAndRestoreBackup` if corrupted, verify `/api/v1/ready` returns `200` |
| **2** | **Redis / FastAPI Analytics dependency outage** | Upstream timeout/connection refused from `ANALYTICS_SERVICE_URL` (`1.8s` AbortController timeout) | [analyticsProxyService.ts](file:///e:/Assessment-1/apps/api/src/services/analyticsProxyService.ts) falls back transparently to `source: "local-fallback"` (`200 OK`) | Restart `analytics` container, verify `GET http://analytics:8001/health`, confirm `source === "fastapi"` |
| **3** | **Duplicate jobs / worker crash mid-flight** | Re-enqueued `idempotency_key` or stale `locked_at` in `background_jobs` | `UNIQUE (idempotency_key)` deduplicates inserts (`deduplicated: true`); `recoverStaleProcessingJobs` reclaims orphaned locks safely on boot | Run `POST /api/v1/jobs/recover`, inspect `notifications` row counts, verify zero duplicate deliveries |
| **4** | **External email provider failure** | Rising `worksphere_jobs_dead_letter` metric / failed `email.send` job | Exponential retry backoff (`2^(attempts-1) * 5s`) routes exhausted jobs to `status = 'dead_letter'` cleanly | Restore provider credentials/connectivity, then invoke `POST /api/v1/jobs/:jobId/retry` |
| **5** | **Stale concurrent task updates** | Elevated HTTP `409 CONCURRENCY_CONFLICT` responses | Conditional `WHERE id = ? AND organization_id = ? AND version = ?` rejects stale writes cleanly before touching `tasks` or `activity_events` | Client refreshes latest task `version` and retries update; chronological history stays intact in `activity_events` |
| **6** | **Attempted cross-tenant access** | HTTP `403 TENANT_FORBIDDEN` spikes in JSON structured logs | `requireAuth` resolves authoritative DB `organization_id` (ignoring forged JWT claims); services enforce tenant predicates | Inspect `audit_logs` by `requestId`, revoke suspect user sessions via `POST /api/v1/auth/logout-all` |

---

## 3. Domain-Specific Challenge Verification

**Scenario**: Two users update the same task nearly simultaneously (`expectedVersion = N`), background notification jobs retry, and full auditability is required.
- **No silent overwrites**: Only the transaction whose conditional `UPDATE ... WHERE version = expectedVersion` returns `changes === 1` mutates the row; the second caller receives HTTP `409 CONCURRENCY_CONFLICT`.
- **Complete activity history**: Every successful mutation appends an immutable row to `activity_events` with actor, event type, and timestamp before emitting SSE events.
- **No duplicate notifications on retry**: Background jobs carry deterministic `idempotency_key` constraints (`UNIQUE`), and stale worker locks are recovered cleanly without re-sending already-committed jobs.
