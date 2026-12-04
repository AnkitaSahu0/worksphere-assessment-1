# Captured Test, Migration, Typecheck, Lint & Build Results

All checks below were executed on the Assessment 04 codebase (`E:\Assessment-1`) after final edits:

## 1. TypeScript Builds (`@worksphere/shared`, `@worksphere/api`)

- `npm run build --workspace=@worksphere/shared` -> **passed** (exit code `0`)
- `npm run build --workspace=@worksphere/api` -> **passed** (exit code `0`)

## 2. Database Migrations (`@worksphere/api`)

```text
> @worksphere/api@1.0.0 db:migrate
> tsx src/db/migrate.ts

{
  "sqlitePath": "./data/worksphere.db",
  "postgresMigrationFilesFound": [
    "001_initial_schema.sql",
    "002_attachments_concurrency_and_audit.sql",
    "003_auth_sessions_and_revocation.sql"
  ],
  "appliedMigrations": [
    { "version": "001", "name": "001_initial_schema.sql" },
    { "version": "002", "name": "002_attachments_concurrency_and_audit.sql" },
    { "version": "003", "name": "003_auth_sessions_and_revocation.sql" }
  ]
}
Migration check complete: { applied: [], skipped: [] }
```

## 3. Workspace Typecheck & Lint

- `npm run typecheck` (`@worksphere/shared`, `@worksphere/api`, `@worksphere/web`) -> **passed** (exit code `0`)
- `npm run lint` (`next lint` in `@worksphere/web`) -> **passed** (`✔ No ESLint warnings or errors`)

## 4. API Automated Tests (`@worksphere/api`)

```text
> @worksphere/api@1.0.0 test
> jest --runInBand --verbose

PASS src/__tests__/auth-security.test.ts (6.175 s)
  Assessment 04 — Authentication, Token Lifecycle, Revocation & Record-Level Authorization
    √ rejects unauthenticated requests across all protected resource endpoints with 401
    √ immediately revokes both access JWT (via jti) and refresh token on logout
    √ invalidates all existing device sessions on logout-all and single session revocation
    √ rotates sessions and blocks old password after change-password (main path & invalid input)
    √ rejects expired/tampered JWTs and ignores forged role/organizationId claims in tokens
    √ locks login temporarily after 5 consecutive failed attempts (429 failure path)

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

Test Suites: 3 passed, 3 total
Tests:       21 passed, 21 total
```

## 5. Web Automated Tests (`@worksphere/web`)

```text
> @worksphere/web@1.0.0 test
> jest --runInBand --verbose

PASS src/__tests__/frontend.test.tsx (6.602 s)
  WorkSphere Frontend Architecture (Assessment 01)
    √ validates invalid email/password on LoginForm before submitting
    √ submits LoginForm, redirects to role home, and renders safe error on 401 failure path
    √ auto-generates workspace slug and registers a new organization cleanly
    √ renders accessible role navigation shell with active route indicator and mobile drawer
    √ validates CreateProjectForm inputs and surfaces backend conflict error safely
    √ allows team members to update assigned task status and displays backend 403 errors safely
    √ validates password complexity and triggers sign-out-all in SecurityWorkspaceClient

Test Suites: 1 passed, 1 total
Tests:       7 passed, 7 total
```

## 6. Next.js Production Build (`@worksphere/web`)

- `npm run build --workspace=@worksphere/web` -> **passed** (exit code `0`, `✓ Compiled successfully`, `Generating static pages (29/29)`, including `/security` and `/api/v1/[...path]`).
