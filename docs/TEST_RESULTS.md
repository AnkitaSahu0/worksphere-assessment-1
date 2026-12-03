# Captured Test & Verification Results (Assessment 01)

Captured on: `2026-12-03`  
Environment: Windows (`Node.js v24.15.0`, `npm 11.12.1`)

---

## 1. Typechecking & Linting

- `npm run build --workspace=@worksphere/shared`: **PASSED** (exit code `0`)
- `npm run typecheck --workspace=@worksphere/api`: **PASSED** (exit code `0`)
- `npm run build --workspace=@worksphere/api`: **PASSED** (exit code `0`)
- `npm run typecheck --workspace=@worksphere/web`: **PASSED** (exit code `0`)
- `npm run lint --workspace=@worksphere/web`: **PASSED** (`✔ No ESLint warnings or errors`)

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
   Generating static pages (20/20)
 ✓ Generating static pages (20/20)
   Finalizing page optimization ...
   Collecting build traces ...
```

All 20 App Router routes compiled cleanly, with all protected role routes (`/platform`, `/owner`, `/manager`, `/member`, `/auditor` and subroutes) rendered dynamically (`ƒ`) on the server.

---

## 3. Express API Automated Tests (`npm run test --workspace=@worksphere/api`)

Framework: **Jest + Supertest** (`apps/api/src/__tests__/api.test.ts`)

```text
PASS src/__tests__/api.test.ts (10.65 s)
  WorkSphere Core API — Auth, RBAC, Validation & Tenant Isolation
    √ returns liveness and readiness probes with X-Request-Id header (264 ms)
    √ rejects invalid login input with structured 400 validation errors and no stack trace (156 ms)
    √ handles wrong password safely without leaking account metadata (failure path) (209 ms)
    √ rotates refresh tokens and blocks reuse of revoked tokens (failure path) (215 ms)
    √ enforces RBAC across platform admin, org owner, project manager, and team member (605 ms)
    √ strictly isolates tenant data between Acme Cloud and Northstar BioLabs (303 ms)
    √ restricts team members to status/description updates on their own assigned tasks only (199 ms)
    √ blocks suspended organization users from signing in or mutating resources (266 ms)

Test Suites: 1 passed, 1 total
Tests:       8 passed, 8 total
```

---

## 4. Next.js Frontend Automated Tests (`npm run test --workspace=@worksphere/web`)

Framework: **Jest + React Testing Library** (`apps/web/src/__tests__/frontend.test.tsx`)

```text
PASS src/__tests__/frontend.test.tsx (5.521 s)
  WorkSphere Frontend Architecture (Assessment 01)
    √ validates invalid email/password on LoginForm before submitting (801 ms)
    √ submits LoginForm, redirects to role home, and renders safe error on 401 failure path (1009 ms)
    √ renders accessible role navigation shell with active route indicator and mobile drawer (220 ms)
    √ validates CreateProjectForm inputs and surfaces backend conflict error safely (495 ms)
    √ allows team members to update assigned task status and displays backend 403 errors safely (228 ms)

Test Suites: 1 passed, 1 total
Tests:       5 passed, 5 total
```

---

## 5. Live End-to-End Integration Smoke Check

Verified with built Express API (`port 4100`) and built Next.js production server (`port 3100`):

- `GET /api/v1/health` -> `200`
- `GET /api/v1/ready` -> `200`
- `GET /api/docs/` -> `200` (Swagger UI served)
- `GET /login` -> `200`
- `GET /owner` (unauthenticated) -> `307` redirect to `/login`
- `POST /api/v1/auth/login` (via Next.js `/api/v1` proxy as `owner@acme.io`) -> `200`, `2` `HttpOnly` cookies issued (`ws_access`, `ws_refresh`)
- `GET /owner` (with Acme Owner cookie) -> `200`, rendered `Acme Cloud Systems`
- `GET /platform` (with Acme Owner cookie) -> `307` redirect to `/unauthorized`
