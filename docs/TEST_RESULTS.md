# Captured Test & Verification Results (Assessments 01 & 02)

Captured on: `2026-12-04`  
Environment: Windows (`Node.js v24.15.0`, `npm 11.12.1`)

---

## 1. Typechecking & Linting

- `npm run build --workspace=@worksphere/shared`: **PASSED** (exit code `0`)
- `npm run build --workspace=@worksphere/api`: **PASSED** (exit code `0`)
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

All 28 App Router routes compiled cleanly, including `/owner/teams`, `/owner/activity`, `/manager/teams`, `/manager/activity`, `/member/activity`, `/auditor/activity`, `/register`, `/accept-invite`, and `/api/v1/[...path]`.

---

## 3. Express API Automated Tests (`npm run test --workspace=@worksphere/api`)

Framework: **Jest + Supertest** (`apps/api/src/__tests__/api.test.ts`)

```text
PASS src/__tests__/api.test.ts (9.635 s)
  WorkSphere Core API — Auth, RBAC, Validation & Tenant Isolation
    √ returns liveness and readiness probes with X-Request-Id header (248 ms)
    √ rejects invalid login input with structured 400 validation errors and no stack trace (164 ms)
    √ handles wrong password safely without leaking account metadata (failure path) (201 ms)
    √ rotates refresh tokens and blocks reuse of revoked tokens (failure path) (233 ms)
    √ enforces RBAC across platform admin, org owner, project manager, and team member (612 ms)
    √ strictly isolates tenant data between BharatCloud Tech and Nakshatra Health (290 ms)
    √ restricts team members to status/description updates on their own assigned tasks only (218 ms)
    √ blocks suspended organization users from signing in or mutating resources (293 ms)
    √ registers a new organization self-service, activates an invitation, and enforces task delete RBAC (517 ms)
    √ supports teams, milestones, task comments, and activity history with validation and tenant isolation (478 ms)

Test Suites: 1 passed, 1 total
Tests:       10 passed, 10 total
```

---

## 4. Next.js Frontend Automated Tests (`npm run test --workspace=@worksphere/web`)

Framework: **Jest + React Testing Library** (`apps/web/src/__tests__/frontend.test.tsx`)

```text
PASS src/__tests__/frontend.test.tsx (5.382 s)
  WorkSphere Frontend Architecture (Assessment 01)
    √ validates invalid email/password on LoginForm before submitting (527 ms)
    √ submits LoginForm, redirects to role home, and renders safe error on 401 failure path (557 ms)
    √ auto-generates workspace slug and registers a new organization cleanly (1091 ms)
    √ renders accessible role navigation shell with active route indicator and mobile drawer (146 ms)
    √ validates CreateProjectForm inputs and surfaces backend conflict error safely (446 ms)
    √ allows team members to update assigned task status and displays backend 403 errors safely (185 ms)

Test Suites: 1 passed, 1 total
Tests:       6 passed, 6 total
```
