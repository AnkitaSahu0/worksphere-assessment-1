# Captured Test & Verification Results (Assessments 01, 02 & 03)

Captured on: `2026-12-04`  
Environment: Windows (`Node.js v24.15.0`, `npm 11.12.1`)

---

## 1. Migrations, Typechecking & Linting

- `npm run build --workspace=@worksphere/shared`: **PASSED** (exit code `0`)
- `npm run build --workspace=@worksphere/api`: **PASSED** (exit code `0`)
- `npm run db:migrate --workspace=@worksphere/api`: **PASSED** (`001_initial_schema.sql`, `002_attachments_concurrency_and_audit.sql` tracked with SHA-256 checksums)
- `npm run typecheck`: **PASSED** across `@worksphere/shared`, `@worksphere/api`, and `@worksphere/web` (exit code `0`)
- `npm run lint`: **PASSED** (`✔ No ESLint warnings or errors`)

---

## 2. Production Next.js Build (`npm run build --workspace=@worksphere/web`)

```text
> @worksphere/web@1.0.0 build
> next build

   ▲ Next.js 15.2.3

   Creating an optimized production build ...
 ✓ Compiled successfully
   Linting and checking validity of types ...
   Collecting page data ...
   Generating static pages (28/28)
 ✓ Generating static pages (28/28)
   Finalizing page optimization ...
   Collecting build traces ...
```

---

## 3. Express API Automated Tests (`npm run test --workspace=@worksphere/api`)

Framework: **Jest + Supertest** (`api.test.ts` + `data-model.test.ts`)

```text
PASS src/__tests__/data-model.test.ts
  Assessment 03 — Data Model, Migrations, Constraints, Concurrency & Attachments
    √ tracks schema migrations with checksums and ships matching PostgreSQL migration files
    √ enforces normalized memberships, composite tenant foreign keys, and check constraints at the SQL layer
    √ enforces optimistic concurrency control (409 CONCURRENCY_CONFLICT) on stale task updates
    √ supports Idempotency-Key safe retries and rejects conflicting payloads with 409
    √ manages task attachments with validation, duplicate checksum rejection, RBAC, and tenant isolation

PASS src/__tests__/api.test.ts
  WorkSphere Core API — Auth, RBAC, Validation & Tenant Isolation
    √ returns liveness and readiness probes with X-Request-Id header
    √ rejects invalid login input with structured 400 validation errors and no stack trace
    √ handles wrong password safely without leaking account metadata (failure path)
    √ rotates refresh tokens and blocks reuse of revoked tokens (failure path)
    √ enforces RBAC across platform admin, org owner, project manager, and team member
    √ strictly isolates tenant data between BharatCloud Tech and Nakshatra Health
    √ restricts team members to status/description updates on their own assigned tasks only
    √ blocks suspended organization users from signing in or mutating resources
    √ registers a new organization self-service, activates an invitation, and enforces task delete RBAC
    √ supports teams, milestones, task comments, and activity history with validation and tenant isolation

Test Suites: 2 passed, 2 total
Tests:       15 passed, 15 total
```

---

## 4. Next.js Frontend Automated Tests (`npm run test --workspace=@worksphere/web`)

Framework: **Jest + React Testing Library** (`apps/web/src/__tests__/frontend.test.tsx`)

```text
PASS src/__tests__/frontend.test.tsx
  WorkSphere Frontend Architecture (Assessment 01)
    √ validates invalid email/password on LoginForm before submitting
    √ submits LoginForm, redirects to role home, and renders safe error on 401 failure path
    √ auto-generates workspace slug and registers a new organization cleanly
    √ renders accessible role navigation shell with active route indicator and mobile drawer
    √ validates CreateProjectForm inputs and surfaces backend conflict error safely
    √ allows team members to update assigned task status and displays backend 403 errors safely

Test Suites: 1 passed, 1 total
Tests:       6 passed, 6 total
```
