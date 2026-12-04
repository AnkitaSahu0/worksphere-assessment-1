# WorkSphere Architecture & Engineering Decisions (Assessments 01 & 02)

## 1. Service Boundaries & Entity Ownership

| Service | Responsibility | Authoritative Entities Owned |
| --- | --- | --- |
| **`apps/web` (Next.js 15 App Router)** | Role-specific UI layouts, SSR auth gating, accessible navigation, reusable RHF+Zod forms, TanStack Query client cache | None (stateless presentation & BFF proxy to `/api/v1/*`) |
| **`apps/api` (Express.js REST API)** | Authentication, JWT/refresh token lifecycle, RBAC & tenant isolation, input validation, audit logging, business rules | `organizations`, `users`, `refresh_tokens`, `invitations`, `teams`, `team_members`, `projects`, `milestones`, `tasks`, `comments`, `activity_events`, `audit_logs` |
| **`packages/shared`** | Single source of truth for Zod schemas, role/permission matrix, and TypeScript DTOs shared across web and API | Schema & contract definitions |

### Express Layered Module Separation (Assessment 02)
- **Routes (`apps/api/src/routes/v1/`)**: Declarative HTTP endpoint wiring (`auth`, `platform`, `org`, `teams`, `projects`, `milestones`, `tasks`, `comments`, `activity`, `health`).
- **Controllers (`apps/api/src/controllers/`)**: Request parsing (`params`, `query`, `auth`, `requestId`), service delegation, and consistent `{ data, meta, requestId }` response formatting.
- **Services (`apps/api/src/services/`)**: Domain rules, RBAC and tenant ownership checks, transactional writes, and automatic `audit_logs` + `activity_events` recording.
- **Repositories (`apps/api/src/repositories/`)**: Pure parameterized SQL queries and mutations isolated from HTTP types.
- **Validation & Middleware (`apps/api/src/middleware/`)**: `requestId`, `auth` (JWT + cookie extraction), `requireRole`/`requirePermission`/`requireTenantContext`, `validateBody` (Zod), and safe `errorHandler`.

---

## 2. Deliberate Server vs. Client Component Boundaries

1. **Protected Layouts (`app/<role>/layout.tsx`) — Server Components**:
   - Execute `requireServerRole([...])` on every request using `next/headers` (`cookies()`), forwarding session cookies to `GET /api/v1/auth/me`.
   - Unauthenticated requests redirect to `/login` (`307`) on the server before protected HTML renders.
   - Cross-role requests (e.g., a Team Member navigating to `/owner` or `/platform`) redirect to `/unauthorized` (`307`).
2. **Initial Page Hydration (`app/<role>/**/page.tsx`) — Server Components**:
   - Fetch initial tenant-scoped datasets (`projects`, `tasks`, `members`, `invitations`, `audit-logs`) on the server with `cache: 'no-store'`.
   - Avoid exposing raw access tokens to client-side JavaScript (`localStorage`).
3. **Interactive Workspaces (`components/workspaces/*`, `components/forms/*`, `RoleShell.tsx`) — Client Components (`'use client'`)**:
   - Scoped strictly to interactive islands: TanStack Query mutations with cache invalidation (`useQueryClient().invalidateQueries`), modal dialogs with Escape handling, responsive mobile sidebar drawer, and RHF + Zod validation feedback.

---

## 3. Security, Concurrency & Failure Handling

- **Authentication & Token Revocation**:
  - `POST /api/v1/auth/login` verifies `scrypt` salted password hashes via `crypto.timingSafeEqual`, issues a 15-minute signed JWT access token (`ws_access` `HttpOnly` cookie) and a 7-day opaque refresh token (`ws_refresh` `HttpOnly` cookie).
  - Refresh tokens are stored as SHA-256 digests in `refresh_tokens`. `POST /api/v1/auth/refresh` performs atomic single-use rotation inside a database transaction (`BEGIN IMMEDIATE ... COMMIT`). Reuse of an already-revoked refresh token immediately revokes all active refresh tokens for that user (`REFRESH_REVOKED`).
- **RBAC & Multi-Tenant Isolation**:
  - `requireAuth` checks user active status and parent organization `status === 'active'` on every authenticated request; suspended tenants are immediately blocked (`403 ORG_SUSPENDED`).
  - `requireTenantContext` ensures every org-scoped endpoint resolves `organization_id` exclusively from the verified JWT/user record—never from client-supplied query or body parameters.
  - Cross-organization resource reads or writes return `403 TENANT_FORBIDDEN`.
  - `team_member` mutations on `PATCH /api/v1/tasks/:taskId` are restricted to tasks assigned to `req.auth.userId` and only allow `status` or `description` updates (`403 ROLE_FIELD_FORBIDDEN` / `TASK_ASSIGNEE_FORBIDDEN`).
- **Safe Error Handling**:
  - `errorHandler` formats all errors into `{ error: { code, message, details?, requestId } }`. Unexpected 5xx errors log internally with `requestId` and return a generic safe message—never stack traces or SQL details.

---

## 4. Documented Trade-Offs

1. **Same-Origin Next.js Rewrite Proxy (`/api/v1/*` -> Express)**:
   - *Choice*: Client components call `/api/v1/*` on Next.js, which proxies to Express (`INTERNAL_API_URL`).
   - *Rationale*: Keeps `HttpOnly`, `SameSite=Lax` cookies strictly first-party across `localhost:3000` and `localhost:4000`, simplifying CSRF posture and avoiding CORS preflight overhead in production behind a reverse proxy.
2. **Built-in `node:sqlite` Local Store + PostgreSQL DDL (`db/postgres/001_init.sql`)**:
   - *Choice*: Default local execution uses Node 24's built-in `node:sqlite` (`DatabaseSync`) with foreign keys and transactions, while maintaining PostgreSQL DDL and Docker Compose definitions.
   - *Rationale*: Enables evaluators to clone and run `npm install && npm run dev && npm test` with zero external database setup, while keeping SQL semantics aligned with PostgreSQL.
3. **Jest + `ts-jest` for Automated Testing**:
   - *Choice*: Uses Jest (explicitly approved alongside Vitest in Section 4 of the brief) instead of Vitest.
   - *Rationale*: Pure JS/TS execution via `ts-jest` and `next/jest` runs reliably across Windows environments with strict Application Control policies that block native `.node` rollup binaries.
