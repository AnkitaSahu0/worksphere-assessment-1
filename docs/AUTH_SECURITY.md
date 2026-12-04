# Assessment 04 – Authentication, Token Lifecycle & Server-Side RBAC

WorkSphere implements end-to-end authentication, session revocation, brute-force protection, and record-level multi-tenant authorization enforced strictly on the Express backend (`apps/api/src/middleware/auth.ts` and `apps/api/src/services/authService.ts`).

---

## 1. Token Architecture & Revocation

| Token Type | Storage / Transport | Lifetime | Claims / Metadata | Revocation Mechanism |
| --- | --- | --- | --- | --- |
| **Access Token (JWT)** | `httpOnly` cookie (`ws_access`) + `Authorization: Bearer` | Short-lived (`jwtAccessTtl`, e.g. `15m`) | `sub`, `email`, `role`, `organizationId`, `jti` (UUID), `tv` (`token_version`), `type: 'access'` | Immediate single-token revocation via `revoked_access_tokens (jti)` on `/auth/logout`, plus global invalidation via `users.token_version` bump (`tv !== token_version` -> `401 SESSION_REVOKED`) |
| **Refresh Token** | `httpOnly` cookie (`ws_refresh`) + JSON body option | Multi-day (`jwtRefreshTtlDays`) | Opaque 48-byte `base64url` random token stored hashed (`SHA-256`) in `refresh_tokens` with `family_id`, `user_agent`, `ip_address`, `expires_at`, `revoked_at` | Atomic single-use rotation (`UPDATE refresh_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL` inside `withTransaction`) |

### Refresh-Token Rotation & Reuse Detection (`rotateRefreshToken`)

1. Incoming refresh token is hashed (`hashToken`) and looked up in `refresh_tokens`.
2. If `revoked_at` is already populated (replayed token), the backend treats it as credential theft and revokes **every active token in the entire `family_id`** (or all active tokens for the `user_id` when `family_id` is null), returning `401 REFRESH_REVOKED`.
3. Under concurrent refresh requests racing on the same token, `UPDATE refresh_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL` inside `withTransaction` guarantees at most **one** winner (`changes === 1`); losing concurrent requests see `changes === 0`, revoke the `family_id`, and fail safely with `401 REFRESH_REVOKED`.

---

## 2. Login Brute-Force Lockout (`login_attempts`)

- `checkLoginRateLimit` checks `login_attempts` by normalized lowercase email before password verification.
- `recordFailedLoginAttempt` increments `failed_count`; once `MAX_FAILED_LOGIN_ATTEMPTS` (`5`) consecutive failures are reached, `locked_until` is set for `15` minutes (`LOGIN_LOCKOUT_MS`).
- Subsequent attempts during an active lockout window return HTTP `429` (`LOGIN_RATE_LIMITED`) without performing password verification or disclosing whether the account exists.
- A successful sign-in calls `clearLoginAttempts` to reset the counter.

---

## 3. Session Management & Password Changes (`/api/v1/auth/*`)

| Method & Path | Auth | Behavior |
| --- | --- | --- |
| `POST /api/v1/auth/login` | Public (rate-limited) | Verifies scrypt password hash, active user status, and active organization status; returns user + short-lived access & rotated refresh tokens |
| `POST /api/v1/auth/register-organization` | Public | Creates organization (`active`), owner user (`token_version = 1`), and membership inside a transaction |
| `POST /api/v1/auth/accept-invite` | Public | Validates pending, unexpired invitation matching email and creates user + membership atomically |
| `POST /api/v1/auth/refresh` | Refresh token | Atomically rotates refresh token within its `family_id` and issues new access JWT with current DB `role` & `token_version` |
| `POST /api/v1/auth/logout` | Optional | Marks submitted refresh token revoked and inserts access JWT `jti` into `revoked_access_tokens` (`401 ACCESS_REVOKED` immediately) |
| `POST /api/v1/auth/logout-all` | `requireAuth` | Increments `users.token_version`, revokes all active `refresh_tokens` for the user, clears cookies, and audits `SESSIONS_REVOKED_ALL` |
| `GET /api/v1/auth/sessions` | `requireAuth` | Lists non-revoked, unexpired refresh sessions (`userAgent`, `ipAddress`, `createdAt`, `expiresAt`, `isCurrent`) |
| `DELETE /api/v1/auth/sessions/:sessionId` | `requireAuth` | Verifies session exists (`404 SESSION_NOT_FOUND`) and `row.user_id === req.auth.userId` (`403 SESSION_FORBIDDEN`), then revokes that session |
| `POST /api/v1/auth/change-password` | `requireAuth` | Verifies `currentPassword` (`401 INVALID_CURRENT_PASSWORD`), validates new password rules via Zod (`changePasswordSchema`), updates hash, increments `token_version` (invalidating all other sessions), and issues a fresh session |
| `GET /api/v1/auth/me` | `requireAuth` | Returns authoritative current user context from DB |

---

## 4. Server-Side RBAC & Tenant Isolation

- **Never trust JWT claims alone**: `createAuthMiddleware` (`requireAuth`) queries `users` joined with `organizations` on every authenticated request to resolve authoritative `role`, `status`, `organization_id`, `org_status`, and `token_version`. Even if a token was issued before a role change, suspension, or `logout-all`, the database state governs authorization immediately.
- **Middleware Guards**:
  - `requireRole(...allowedRoles)` enforces coarse role gates (`platform_admin`, `org_owner`, `project_manager`, `team_member`, `auditor`), returning `403 ROLE_FORBIDDEN`.
  - `requirePermission(permission)` checks `@worksphere/shared` RBAC matrix (`hasPermission`), returning `403 PERMISSION_FORBIDDEN`.
  - `requireTenantContext` ensures `req.auth.organizationId` is non-null for organization-scoped endpoints (`403 TENANT_CONTEXT_REQUIRED`).
- **Record-Level Ownership & Tenant Checks**: Services scope queries and mutations by `actor.organizationId` (and assignee/owner checks for `team_member` task updates) and validate cross-tenant foreign-key references inside services and PostgreSQL/SQLite composite FKs (`403`/`404` without leaking cross-tenant data or stack traces).

---

## 5. Database Schema Additions (`003_auth_sessions_and_revocation.sql`)

- `users.token_version INTEGER NOT NULL DEFAULT 1`
- `refresh_tokens.family_id`, `refresh_tokens.user_agent`, `refresh_tokens.ip_address`
- `revoked_access_tokens (jti PK, user_id, expires_at, revoked_at)`
- `login_attempts (email PK, failed_count, locked_until, updated_at)`

---

## 6. Frontend Security Workspace

- Added `/security` (`apps/web/src/app/security/page.tsx` + `SecurityWorkspaceClient.tsx`) linked from `RoleShell` (`"Security & Sessions"`), allowing signed-in users across all roles to inspect active sessions, revoke individual devices, rotate credentials safely (`POST /auth/change-password`), and sign out all devices (`POST /auth/logout-all`).
