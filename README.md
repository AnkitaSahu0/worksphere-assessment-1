# WorkSphere — Assessment 01: Frontend Architecture & Core Multi-Tenant API

WorkSphere is a multi-tenant B2B SaaS work-management platform built for **Assessment 01 (Frontend Architecture)** of the WorkSphere project brief. It pairs a **Next.js App Router** frontend with a **Node.js + Express** REST API that enforces authentication, role-based access control (RBAC), input validation, and strict organization tenant isolation on the server.

---

## Implemented Scope & Transparency Note

Per the assessment guidelines (*"A partial or mocked implementation must be clearly identified"*):

- **Fully implemented and live-enforced (Assessment 01)**:
  - Responsive Next.js 15 App Router UI with role-specific layouts for **Platform Administrator** (`/platform`), **Organization Owner** (`/owner`), **Project Manager** (`/manager`), **Team Member** (`/member`), and **Compliance Auditor** (`/auditor`).
  - Deliberate Server Component auth guards (`requireServerRole`) & initial data hydration paired with TanStack Query + React Hook Form + Zod Client Component islands.
  - Express `/api/v1` REST API with JWT access tokens, rotating database-backed refresh tokens (`HttpOnly` cookies + `Bearer` header support), RBAC permission middleware, tenant isolation, structured JSON logging, `X-Request-Id` correlation, `/api/v1/health` & `/api/v1/ready`, and OpenAPI/Swagger UI (`/api/docs`).
- **Database persistence trade-off for zero-config local evaluation**:
  - The production PostgreSQL schema (`db/postgres/001_init.sql`) and `docker-compose.yml` (PostgreSQL 16 + Redis 7) are included in the repository.
  - For immediate local evaluation without requiring a running PostgreSQL daemon, the Express API defaults to `DB_DRIVER=sqlite` using Node.js 24's built-in `node:sqlite` (`DatabaseSync`) with foreign keys, check constraints, transactions, and deterministic seed data across two isolated tenants (**BharatCloud Tech** and **Nakshatra Health**).
- **Deferred to subsequent assessments (not implemented here)**:
  - Python/FastAPI analytics microservice, BullMQ/Redis background job workers, and webhook integrations belong to later mandatory assessments in the 15-assessment sequence.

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

## Seeded Evaluation Accounts (Local Testing)

For local evaluation, the seed database initializes these accounts (password `WorkSphere!2026`). You can also register a brand-new organization directly from `/register` or invite and activate members via `/accept-invite`.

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
- [OpenAPI 3.0 Specification](docs/openapi.yaml)
- [Postman Collection](docs/WorkSphere.postman_collection.json)
- [Captured Test Results](docs/TEST_RESULTS.md)
- [PostgreSQL Reference Schema](db/postgres/001_init.sql)
