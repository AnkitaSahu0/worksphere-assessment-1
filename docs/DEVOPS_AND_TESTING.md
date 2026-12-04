# Assessments 09–12: Containers, Git Governance, CI/CD & Testing Strategy

---

## 1. Assessment 09 – Docker, Worker & Environments

### Multi-Service Architecture (`docker-compose.yml`)
- **6 Services**: `postgres` (`postgres:16-alpine`), `redis` (`redis:7-alpine`), `analytics` (`services/analytics/Dockerfile`), `api` (`apps/api/Dockerfile`), `worker` (`apps/api/Dockerfile` running `node apps/api/dist/worker.js`), and `web` (`apps/web/Dockerfile`).
- **Security & Isolation**:
  - Multi-stage Dockerfiles (`deps` -> `builder` -> `runner`) minimize runtime image attack surface.
  - Non-root runtime users across all custom images (`worksphere` UID `1001` in API/worker, `nextjs` UID `1001` in Web, `analytics` UID `1001` in FastAPI).
  - Isolated internal network (`worksphere_internal` with `internal: true`) for Postgres, Redis, Analytics, and Worker; `worksphere_edge` exposes only Web (`3000`) and API (`4000`).
  - Named persistent volumes (`postgres_data`, `redis_data`, `api_data`) and container `HEALTHCHECK` probes on all 6 services.
- **Reproducible Environments**:
  - [.env.example](file:///e:/Assessment-1/.env.example) (local development)
  - [.env.staging.example](file:///e:/Assessment-1/.env.staging.example) (`STRICT_ENV_VALIDATION=true`)
  - [.env.production.example](file:///e:/Assessment-1/.env.production.example) (`STRICT_ENV_VALIDATION=true`, placeholder-only secret injection)
  - `validateRuntimeConfig` in `apps/api/src/config/env.ts` blocks startup in strict mode if default `dev-only` / short secrets are present.

---

## 2. Assessment 10 – Git Collaboration & Repository Hygiene

- **Code Ownership**: [.github/CODEOWNERS](file:///e:/Assessment-1/.github/CODEOWNERS) maps shared contracts, API/migrations, Web UI, Python packages, and Docker/CI files.
- **Pull Requests & Issues**:
  - [.github/PULL_REQUEST_TEMPLATE.md](file:///e:/Assessment-1/.github/PULL_REQUEST_TEMPLATE.md) enforces RBAC, validation, migration, concurrency, and test verification checklists.
  - Issue forms in [.github/ISSUE_TEMPLATE/](file:///e:/Assessment-1/.github/ISSUE_TEMPLATE/bug_report.yml).
- **Branch Protection & Hygiene**:
  - [.github/branch-protection.json](file:///e:/Assessment-1/.github/branch-protection.json) specifies `enforce_admins: true`, `require_code_owner_reviews: true`, conversation resolution, and required status checks.
  - [CONTRIBUTING.md](file:///e:/Assessment-1/CONTRIBUTING.md) documents branch naming, Conventional Commits, and step-by-step conflict resolution.
  - [scripts/validate-repo-hygiene.mjs](file:///e:/Assessment-1/scripts/validate-repo-hygiene.mjs) (`npm run verify:hygiene`) verifies required collaboration files and scans the workspace for accidental private keys or live tokens.

---

## 3. Assessment 11 – CI/CD Pipelines (`.github/workflows/`)

- **[ci.yml](file:///e:/Assessment-1/.github/workflows/ci.yml)**:
  1. `lint-and-typecheck`: builds `@worksphere/shared`, runs workspace `typecheck` and `next lint`.
  2. `node-api-and-web-tests`: runs `db:migrate`, Express API & Web Jest tests (`npm test`), and Next.js production build.
  3. `python-tests`: runs Assessment 05 (`packages/py-processor`) and Assessment 06 (`services/analytics`) `pytest` suites + benchmarks.
  4. `security-and-hygiene-scan`: runs `npm audit --omit=dev --audit-level=high` (advisory) and enforces `node scripts/validate-repo-hygiene.mjs`.
  5. `docker-compose-validate`: validates `docker compose --env-file .env.example config -q` and builds `api`, `web`, and `analytics` Docker images with GHA caching.
  6. `e2e-playwright`: runs Playwright end-to-end verification (`npm run test:e2e`).
- **[cd-staging.yml](file:///e:/Assessment-1/.github/workflows/cd-staging.yml)**: pushes tagged `ghcr.io` images on successful `main` CI runs and deploys to `environment: staging` with post-deploy health probing.
- **[cd-production.yml](file:///e:/Assessment-1/.github/workflows/cd-production.yml)**: approval-gated `environment: production` release workflow (`v*.*.*` tags or manual `workflow_dispatch`) supporting both `deploy` and explicit `rollback` with target tag validation and health-check failure guarding.

---

## 4. Assessment 12 – Multi-Layer Testing Strategy

| Layer | Suite | Coverage Focus | Command |
| --- | --- | --- | --- |
| **API, DB, Auth, Queues, Webhooks & Infra** | Jest + Supertest (`apps/api/src/__tests__/*.test.ts`) | Core REST CRUD, migrations, constraints, OCC (`409`), idempotency, JWT/jti/`token_version` revocation, brute-force `429`, DLQ/recovery, HMAC webhooks, Docker/CI contracts | `npm run test:api` |
| **Frontend Components** | Jest + React Testing Library (`apps/web/src/__tests__/frontend.test.tsx`) | Login validation, registration, RoleShell accessibility, projects/tasks, Security & Sessions, Operations console | `npm run test:web` |
| **Python ETL Streaming** | pytest (`packages/py-processor/tests/test_processor.py`) | CSV/NDJSON streaming, overdue boundaries, quarantine/validation errors, sub-1MB peak heap benchmark | `pytest packages/py-processor/tests` |
| **FastAPI Analytics** | pytest + httpx (`services/analytics/tests/test_analytics_api.py`) | Project health, workload, cycle time, `422` validation, service key / JWT `401`, cross-tenant `403`, safe `500` error handler | `pytest services/analytics/tests` |
| **End-to-End Browser** | Playwright (`e2e/worksphere.spec.ts`) | Invalid credentials error flow, tenant isolation, OCC `409` race, `/operations` DLQ fail & retry flow, role boundary `/unauthorized` redirect | `npm run test:e2e` |
