# WorkSphere — Complete Platform (Assessments 01–15)

WorkSphere is a full-stack multi-tenant B2B SaaS work-management platform built across **Assessments 01–15**:
- **01–04**: Next.js 15 App Router UI, layered Express `/api/v1` REST API, normalized PostgreSQL/SQLite migrations, optimistic concurrency control, idempotency, short-lived JWTs with `jti`/`token_version` revocation, refresh-token rotation, login lockout, and DB-backed RBAC.
- **05–06**: Streaming Python task-activity ETL package ([packages/py-processor](packages/py-processor)) and standalone FastAPI analytics service ([services/analytics](services/analytics)) for project health, workload, and cycle-time percentiles.
- **07–08**: Tenant-isolated Server-Sent Events (`/api/v1/realtime/stream`), SQL-backed background job queues with exponential backoff, dead-letter queue (`dead_letter`), worker-restart lease recovery, transactional email outbox, presigned object storage URLs, RFC 5545 `.ics` calendar feeds, outbound webhooks, and HMAC-signed idempotent billing webhooks.
- **09–12**: Multi-stage non-root Dockerfiles + 6-service `docker-compose.yml` (`postgres`, `redis`, `analytics`, `api`, `worker`, `web`), `CODEOWNERS`/PR templates/branch protection rules, GitHub Actions CI + GHCR/staging + approval-gated production release & rollback, and Playwright E2E testing.
- **13–15**: OpenAPI/Swagger specs & versioning for Node and FastAPI, hardened TLS Nginx proxy + restricted production topology + SHA-256 verified backup/restore + `/api/v1/metrics` telemetry, architecture/data-flow diagrams, and automated incident response drills & RCA.

---

## Implemented Scope & Transparency Note

Per the assessment guidelines (*"A partial or mocked implementation must be clearly identified"*):

- **Fully implemented and live-enforced (Assessments 01 & 02)**:
  - Responsive Next.js 15 App Router UI with role-specific layouts for **Platform Administrator** (`/platform`), **Organization Owner** (`/owner`), **Project Manager** (`/manager`), **Team Member** (`/member`), and **Compliance Auditor** (`/auditor`).
  - Versioned Express `/api/v1` REST APIs with separated **routes**, **controllers**, **services**, **repositories**, **validation** (Zod), and **middleware** for:
    - **Organizations & Invitations** (`/api/v1/platform/organizations`, `/api/v1/org/members`, `/api/v1/org/invitations`, `/api/v1/auth/register-organization`, `/api/v1/auth/accept-invite`)
    - **Teams** (`/api/v1/teams`, `/api/v1/teams/:teamId/members`)
    - **Projects & Milestones** (`/api/v1/projects`, `/api/v1/projects/:projectId/milestones`, `/api/v1/milestones/:milestoneId`)
    - **Tasks & Comments** (`/api/v1/tasks`, `/api/v1/tasks/:taskId/comments`, `/api/v1/comments/:commentId`)
    - **Activity History & Audit Logs** (`/api/v1/activity`, `/api/v1/org/audit-logs`, `/api/v1/platform/audit-logs`)
  - JWT access tokens + rotating database-backed refresh tokens (`HttpOnly` cookies + `Bearer` header support), RBAC permission middleware, tenant isolation, structured JSON logging, `X-Request-Id` correlation, `/api/v1/health` & `/api/v1/ready`, and OpenAPI/Swagger UI (`/api/docs`).
- **Database persistence trade-off for zero-config local evaluation**:
  - The production PostgreSQL schema (`db/postgres/001_init.sql`) and `docker-compose.yml` (PostgreSQL 16 + Redis 7) are included in the repository.
  - For immediate local evaluation without requiring a running PostgreSQL daemon, the Express API defaults to `DB_DRIVER=sqlite` using Node.js 24's built-in `node:sqlite` (`DatabaseSync`) with foreign keys, check constraints, transactions, and deterministic seed data across two isolated tenants (**BharatCloud Tech** and **Nakshatra Health**).
- **Python & FastAPI Modules (Assessments 05 & 06)**:
  - `packages/py-processor` provides constant-memory CSV/NDJSON streaming metrics & overdue reports (`pytest` + memory benchmark).
  - `services/analytics` provides an independently deployable FastAPI service (`pytest` + latency benchmark), integrated cleanly via `/api/v1/analytics/summary` with safe local fallback when the standalone service is offline.

---

## Technology Stack

| Layer | Implementation |
| --- | --- |
| **Frontend** | React 19, Next.js 15 (App Router), TypeScript, Tailwind CSS v4 |
| **State & Validation** | TanStack Query v5, React Hook Form, Zod (shared schemas in `@worksphere/shared`) |
| **Core Backend** | Node.js, Express.js, TypeScript, Helmet, CORS, Cookie-Parser |
| **Auth & Security** | JWT access tokens, rotating SHA-256 hashed refresh tokens with reuse revocation, `scrypt` password hashing, RBAC + tenant-scope enforcement |
| **Persistence** | Built-in `node:sqlite` (local default) + PostgreSQL DDL (`db/postgres/001_init.sql`) |
| **Testing** | Jest, Supertest, React Testing Library, `ts-jest` |
| **API Docs** | OpenAPI 3.0.3 (`docs/openapi.yaml`) + Swagger UI (`/api/docs`) + Postman Collection (`docs/WorkSphere.postman_collection.json`) |
| **DevOps** | Docker, Docker Compose, GitHub Actions CI (`.github/workflows/ci.yml`) |

---

## Quick Start (Local Development)

### Prerequisites
- **Node.js** `>= 22.0.0` (tested on `v24.15.0`)
- **npm** `>= 10.0.0`

### 1. Configure Environment
Copy the safe template (never commit `.env` files):

```bash
cp .env.example .env
```

### 2. Install Dependencies & Build Shared Contracts

```bash
npm install
npm run build --workspace=@worksphere/shared
```

### 3. Run Both Servers (API + Web)

```bash
npm run dev
```

- **Next.js Frontend**: `http://localhost:3000`
- **Express Core API**: `http://localhost:4000/api/v1`
- **Swagger UI Docs**: `http://localhost:4000/api/docs`

*(If running production builds locally, run `npm run build` first, then start `npm run start --workspace=@worksphere/api` and `npm run start --workspace=@worksphere/web`.)*

---

## Seeded Evaluation Accounts

All seeded accounts share the development password `WorkSphere!2026`. You can also click any persona card on `/login` to populate credentials.

| Role | Tenant Organization | Name | Email | Default Route |
| --- | --- | --- | --- | --- |
| **Platform Administrator** | Platform-Wide (Global) | Rajesh Sharma | `admin@worksphere.io` | `/platform` |
| **Organization Owner** | BharatCloud Tech | Ananya Iyer | `owner@bharatcloud.in` | `/owner` |
| **Project Manager** | BharatCloud Tech | Vikram Deshmukh | `pm@bharatcloud.in` | `/manager` |
| **Team Member** | BharatCloud Tech | Priya Nair | `member@bharatcloud.in` | `/member` |
| **Compliance Auditor** | BharatCloud Tech | Siddharth Verma | `auditor@bharatcloud.in` | `/auditor` |
| **Organization Owner** | Nakshatra Health | Kavita Joshi | `owner@nakshatra.in` | `/owner` |

> **Tenant Isolation Verification**: Sign in as `owner@bharatcloud.in` and compare visible projects (`WEB`, `OPS`, `RPT`) with `owner@nakshatra.in` (`CLINIC`). Cross-tenant lookups or mutations are rejected by Express with `403 TENANT_FORBIDDEN`.

---

## Running Automated Tests & Quality Checks

```bash
# Typecheck all workspaces
npm run typecheck

# Lint Next.js frontend
npm run lint

# Run Express API Supertest suite + Next.js RTL suite
npm test
```

See [docs/TEST_RESULTS.md](docs/TEST_RESULTS.md) for captured test output and live smoke verification results.

---

## Documentation Index

- [Architecture & Trade-offs](docs/ARCHITECTURE.md)
- [Data Model, Migrations & Concurrency (Assessment 03)](docs/DATA_MODEL.md)
- [Authentication, Revocation & RBAC (Assessment 04)](docs/AUTH_SECURITY.md)
- [Python Processing, FastAPI Analytics, Queues & Integrations (Assessments 05–08)](docs/ADVANCED_MODULES.md)
- [Docker, Git Governance, CI/CD & Testing Strategy (Assessments 09–12)](docs/DEVOPS_AND_TESTING.md)
- [Production Deployment, Backups & Monitoring (Assessment 14)](docs/PRODUCTION_DEPLOYMENT.md)
- [Architecture Diagrams & Incident Response RCA (Assessment 15)](docs/ARCHITECTURE_AND_INCIDENTS.md)
- [Contributing & Conflict Resolution Guide](CONTRIBUTING.md)
- [OpenAPI 3.0 Specification](docs/openapi.yaml)
- [Postman Collection](docs/WorkSphere.postman_collection.json)
- [Captured Test Results](docs/TEST_RESULTS.md)
- [PostgreSQL Migrations](db/postgres/migrations)
