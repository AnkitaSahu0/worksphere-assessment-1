# WorkSphere Data Model & Design Decisions (Assessment 03)

## 1. Entity Relationship Diagram

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ MEMBERSHIPS : has
    USERS ||--o{ MEMBERSHIPS : joins
    ORGANIZATIONS ||--o{ INVITATIONS : issues
    ORGANIZATIONS ||--o{ TEAMS : owns
    TEAMS ||--o{ TEAM_MEMBERS : contains
    USERS ||--o{ TEAM_MEMBERS : assigned
    ORGANIZATIONS ||--o{ PROJECTS : owns
    PROJECTS ||--o{ MILESTONES : tracks
    PROJECTS ||--o{ TASKS : contains
    TASKS ||--o{ COMMENTS : has
    TASKS ||--o{ ATTACHMENTS : stores
    ORGANIZATIONS ||--o{ ACTIVITY_EVENTS : logs
    ORGANIZATIONS ||--o{ AUDIT_LOGS : audits
    ORGANIZATIONS ||--o{ IDEMPOTENCY_KEYS : deduplicates
```

---

## 2. Key Modeling Decisions

### 2.1 Normalized Tenant & Membership Ownership
- **`organizations` as Root Tenant**: Every tenant-owned record (`memberships`, `invitations`, `teams`, `projects`, `milestones`, `tasks`, `comments`, `attachments`, `activity_events`) carries a non-null `organization_id` referencing `organizations(id) ON DELETE CASCADE`.
- **Identity (`users`) vs. Membership (`memberships`)**: Separating `users` from `memberships (organization_id, user_id, role, status)` normalizes role assignment per organization (3NF) and guarantees via `UNIQUE (organization_id, user_id)` that a user cannot hold duplicate memberships in the same tenant. Platform administrators exist globally (`users.organization_id IS NULL`) without an organization membership row.

### 2.2 Composite Foreign Keys for Database-Enforced Tenant Isolation
- Parent entities (`projects`, `tasks`, `teams`, `memberships`) declare `UNIQUE (organization_id, id)`.
- Child entities (`milestones`, `tasks`, `comments`, `attachments`) reference `(organization_id, project_id)` or `(organization_id, task_id)` via **composite foreign keys**:
  ```sql
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id) ON DELETE CASCADE
  FOREIGN KEY (organization_id, task_id) REFERENCES tasks(organization_id, id) ON DELETE CASCADE
  ```
- **Why this matters**: Even if a bug in application code passes a valid `projectId` from Organization B while inserting a task for Organization A, the database engine itself rejects the row with a foreign-key constraint violation.

### 2.3 Concurrency, Duplicate Requests & Safe Retries
- **Optimistic Concurrency Control (`version`)**:
  - `projects` and `tasks` carry `version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1)`.
  - Updates that supply `expectedVersion` execute `UPDATE ... SET ..., version = version + 1 WHERE id = ? AND organization_id = ? AND version = ?`.
  - If another request updated the row concurrently, `0` rows match and the API rolls back and returns `409 CONCURRENCY_CONFLICT`.
- **Idempotent Writes (`idempotency_keys`)**:
  - `POST /api/v1/projects`, `POST /api/v1/tasks`, `POST /api/v1/tasks/:taskId/comments`, and `POST /api/v1/tasks/:taskId/attachments` support the `Idempotency-Key` header.
  - `UNIQUE (actor_id, idempotency_key, method, path)` plus a SHA-256 `request_hash` ensures identical retries replay the original `201` response (`X-Idempotent-Replay: true`) without duplicating records, while payload mismatches return `409 IDEMPOTENCY_CONFLICT`.
- **Attachment Deduplication & Bounds**:
  - `attachments` enforces `CHECK (size_bytes > 0 AND size_bytes <= 26214400)` (max 25 MB) and `UNIQUE (organization_id, task_id, checksum_sha256)` so duplicate files on the same task are rejected safely (`409 DUPLICATE_ATTACHMENT`).

### 2.4 Indexing Strategy
- `idx_users_org_role (organization_id, role)` — fast org directory & role filtering.
- `idx_projects_org_status (organization_id, status)` — portfolio dashboard queries.
- `idx_tasks_org_project (organization_id, project_id)` and `idx_tasks_assignee (organization_id, assignee_id, status)` — project boards and "My Work" queues.
- `idx_attachments_org_task (organization_id, task_id, created_at DESC)` and `idx_comments_org_task (organization_id, task_id, created_at ASC)` — task detail drawers.
- `idx_audit_org_created` and `idx_activity_org_created` — paginated reverse-chronological compliance & activity feeds.

---

## 3. Migrations & Persistence Note
- **PostgreSQL Migrations**: Sequential SQL migrations live in `db/postgres/migrations/` (`001_initial_schema.sql`, `002_attachments_concurrency_and_audit.sql`).
- **Migration Runner (`apps/api/src/db/migrator.ts`)**: Tracks applied versions and SHA-256 checksums inside `schema_migrations` within transactions (`BEGIN IMMEDIATE ... COMMIT`), failing loudly on checksum drift and safely skipping already-applied migrations.
- **Run Migration Verification**:
  ```bash
  npm run db:migrate --workspace=@worksphere/api
  ```
- **Transparency Note**: For local testing and serverless environments without a live PostgreSQL instance, the runtime executes the identical normalized schema and constraints on `node:sqlite` (`PRAGMA foreign_keys = ON`).
