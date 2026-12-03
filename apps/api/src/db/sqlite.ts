import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './password';

export type SqliteDb = DatabaseSync;

const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS organizations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  plan TEXT NOT NULL CHECK (plan IN ('starter', 'growth', 'enterprise')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (
    role IN ('platform_admin', 'organization_owner', 'project_manager', 'team_member', 'auditor')
  ),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  job_title TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (
    (role = 'platform_admin' AND organization_id IS NULL) OR
    (role <> 'platform_admin' AND organization_id IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS invitations (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (
    role IN ('organization_owner', 'project_manager', 'team_member', 'auditor')
  ),
  invited_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked')),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  project_key TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('planning', 'active', 'at_risk', 'completed')),
  lead_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  target_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (organization_id, project_key)
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'in_review', 'done')),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  assignee_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  due_date TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id) ON DELETE SET NULL,
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  metadata TEXT NOT NULL DEFAULT '{}',
  request_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_users_org_role ON users(organization_id, role);
CREATE INDEX IF NOT EXISTS idx_projects_org_status ON projects(organization_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_org_project ON tasks(organization_id, project_id);
CREATE INDEX IF NOT EXISTS idx_tasks_assignee ON tasks(organization_id, assignee_id, status);
CREATE INDEX IF NOT EXISTS idx_audit_org_created ON audit_logs(organization_id, created_at DESC);
`;

export function withTransaction<T>(db: SqliteDb, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function createDatabase(sqlitePath: string): SqliteDb {
  if (sqlitePath !== ':memory:') {
    const dir = path.dirname(sqlitePath);
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(sqlitePath);
  db.exec(SCHEMA_SQL);
  seedIfEmpty(db);
  return db;
}

export function seedIfEmpty(db: SqliteDb): void {
  const existing = db.prepare('SELECT COUNT(*) AS count FROM organizations').get() as { count: number };
  if (existing.count > 0) {
    return;
  }

  const defaultPassHash = hashPassword('WorkSphere!2026');

  const orgAcmeId = 'org-acme-001';
  const orgNorthstarId = 'org-northstar-002';

  const platformAdminId = 'usr-platform-001';
  const acmeOwnerId = 'usr-acme-owner-001';
  const acmePmId = 'usr-acme-pm-001';
  const acmeMemberId = 'usr-acme-member-001';
  const acmeMember2Id = 'usr-acme-member-002';
  const acmeAuditorId = 'usr-acme-auditor-001';

  const nsOwnerId = 'usr-ns-owner-001';
  const nsPmId = 'usr-ns-pm-001';
  const nsMemberId = 'usr-ns-member-001';

  withTransaction(db, () => {
    const insertOrg = db.prepare(
      'INSERT INTO organizations (id, name, slug, plan, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    insertOrg.run(orgAcmeId, 'Acme Cloud Systems', 'acme-cloud', 'enterprise', 'active', '2026-09-10T09:00:00.000Z', '2026-09-10T09:00:00.000Z');
    insertOrg.run(orgNorthstarId, 'Northstar BioLabs', 'northstar-bio', 'growth', 'active', '2026-10-02T14:30:00.000Z', '2026-10-02T14:30:00.000Z');

    const insertUser = db.prepare(
      'INSERT INTO users (id, organization_id, email, full_name, password_hash, role, status, job_title, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    insertUser.run(platformAdminId, null, 'admin@worksphere.io', 'Tariq Al-Mansoor', defaultPassHash, 'platform_admin', 'active', 'Principal Platform Administrator', '2026-09-01T08:00:00.000Z');

    insertUser.run(acmeOwnerId, orgAcmeId, 'owner@acme.io', 'Elena Rostova', defaultPassHash, 'organization_owner', 'active', 'VP of Engineering', '2026-09-10T09:05:00.000Z');
    insertUser.run(acmePmId, orgAcmeId, 'pm@acme.io', 'Marcus Vance', defaultPassHash, 'project_manager', 'active', 'Technical Program Manager', '2026-09-11T10:00:00.000Z');
    insertUser.run(acmeMemberId, orgAcmeId, 'member@acme.io', 'Priya Nair', defaultPassHash, 'team_member', 'active', 'Senior Platform Engineer', '2026-09-12T11:20:00.000Z');
    insertUser.run(acmeMember2Id, orgAcmeId, 'lucas@acme.io', 'Lucas Meyer', defaultPassHash, 'team_member', 'active', 'Frontend Systems Engineer', '2026-09-15T13:10:00.000Z');
    insertUser.run(acmeAuditorId, orgAcmeId, 'auditor@acme.io', 'David Chen', defaultPassHash, 'auditor', 'active', 'SOC2 Compliance Auditor', '2026-09-18T16:00:00.000Z');

    insertUser.run(nsOwnerId, orgNorthstarId, 'owner@northstar.io', 'Claire Bennett', defaultPassHash, 'organization_owner', 'active', 'Head of Operations', '2026-10-02T14:35:00.000Z');
    insertUser.run(nsPmId, orgNorthstarId, 'pm@northstar.io', 'Jonas Lindqvist', defaultPassHash, 'project_manager', 'active', 'Clinical Delivery Lead', '2026-10-03T09:15:00.000Z');
    insertUser.run(nsMemberId, orgNorthstarId, 'member@northstar.io', 'Sofia Alvarez', defaultPassHash, 'team_member', 'active', 'Bioinformatics Analyst', '2026-10-04T12:00:00.000Z');

    const insertInvite = db.prepare(
      'INSERT INTO invitations (id, organization_id, email, full_name, role, invited_by, status, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    insertInvite.run('inv-acme-001', orgAcmeId, 'hannah.wu@acme.io', 'Hannah Wu', 'project_manager', acmeOwnerId, 'pending', '2026-12-20T00:00:00.000Z', '2026-11-28T10:15:00.000Z');
    insertInvite.run('inv-acme-002', orgAcmeId, 'omar.farooq@acme.io', 'Omar Farooq', 'team_member', acmeOwnerId, 'pending', '2026-12-22T00:00:00.000Z', '2026-11-30T14:40:00.000Z');
    insertInvite.run('inv-ns-001', orgNorthstarId, 'nina.patel@northstar.io', 'Nina Patel', 'auditor', nsOwnerId, 'pending', '2026-12-25T00:00:00.000Z', '2026-12-01T09:00:00.000Z');

    const insertProject = db.prepare(
      'INSERT INTO projects (id, organization_id, project_key, name, description, status, lead_user_id, target_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    insertProject.run(
      'prj-acme-001',
      orgAcmeId,
      'CORE',
      'Zero-Trust Gateway Migration',
      'Migrate tenant edge routing and token revocation checks to dedicated gateway middleware.',
      'active',
      acmePmId,
      '2026-12-28',
      '2026-10-15T09:00:00.000Z',
      '2026-12-01T10:00:00.000Z',
    );
    insertProject.run(
      'prj-acme-002',
      orgAcmeId,
      'OBS',
      'Audit Stream & SOC2 Export',
      'Structured audit log filtering and automated compliance export pipelines for enterprise customers.',
      'at_risk',
      acmePmId,
      '2026-12-18',
      '2026-11-01T11:30:00.000Z',
      '2026-12-02T08:45:00.000Z',
    );
    insertProject.run(
      'prj-acme-003',
      orgAcmeId,
      'BILL',
      'Usage Metering Portal',
      'Self-service seat and API quota dashboard for workspace administrators.',
      'planning',
      acmeOwnerId,
      '2027-01-30',
      '2026-11-20T15:00:00.000Z',
      '2026-11-25T16:20:00.000Z',
    );
    insertProject.run(
      'prj-ns-001',
      orgNorthstarId,
      'LIMS',
      'Sample Chain-of-Custody v2',
      'Strict tenant-isolated lab tracking workflows for Northstar BioLabs clinical assays.',
      'active',
      nsPmId,
      '2027-01-15',
      '2026-10-18T10:00:00.000Z',
      '2026-11-29T13:10:00.000Z',
    );

    const insertTask = db.prepare(
      'INSERT INTO tasks (id, organization_id, project_id, title, description, status, priority, assignee_id, due_date, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    insertTask.run('tsk-acme-001', orgAcmeId, 'prj-acme-001', 'Enforce HttpOnly refresh rotation on edge API', 'Verify token hash rotation and immediate family revocation on reuse detection.', 'in_progress', 'urgent', acmeMemberId, '2026-12-08', acmePmId, '2026-11-18T09:00:00.000Z', '2026-12-01T11:00:00.000Z');
    insertTask.run('tsk-acme-002', orgAcmeId, 'prj-acme-001', 'Build role-scoped App Router navigation shell', 'Separate Server Component session validation from interactive mobile drawer client island.', 'in_review', 'high', acmeMember2Id, '2026-12-06', acmePmId, '2026-11-19T14:00:00.000Z', '2026-12-02T09:30:00.000Z');
    insertTask.run('tsk-acme-003', orgAcmeId, 'prj-acme-001', 'Add Supertest cross-tenant isolation regression suite', 'Assert 403 responses when Org A credentials query Org B project IDs.', 'done', 'high', acmeMemberId, '2026-12-01', acmePmId, '2026-11-12T08:30:00.000Z', '2026-11-30T17:15:00.000Z');
    insertTask.run('tsk-acme-004', orgAcmeId, 'prj-acme-002', 'Implement immutable audit trail pagination', 'Ensure request_id correlation across Express error responses and audit_logs.', 'todo', 'high', acmeMemberId, '2026-12-12', acmePmId, '2026-11-24T10:00:00.000Z', '2026-11-24T10:00:00.000Z');
    insertTask.run('tsk-acme-005', orgAcmeId, 'prj-acme-002', 'Validate Zod schema parity between web and API', 'Share project and invitation validation rules via @worksphere/shared.', 'in_progress', 'medium', acmeMember2Id, '2026-12-14', acmeOwnerId, '2026-11-26T12:20:00.000Z', '2026-12-01T15:10:00.000Z');
    insertTask.run('tsk-acme-006', orgAcmeId, 'prj-acme-003', 'Draft seat quota telemetry specification', 'Define org seat counting query and monthly aggregation cadence.', 'todo', 'low', acmeMemberId, '2027-01-10', acmeOwnerId, '2026-11-28T09:45:00.000Z', '2026-11-28T09:45:00.000Z');

    insertTask.run('tsk-ns-001', orgNorthstarId, 'prj-ns-001', 'Validate specimen intake barcode schema', 'Reject malformed batch prefixes at API ingress before persistence.', 'in_progress', 'high', nsMemberId, '2026-12-15', nsPmId, '2026-11-20T11:00:00.000Z', '2026-12-01T10:00:00.000Z');

    const insertAudit = db.prepare(
      'INSERT INTO audit_logs (id, organization_id, actor_id, actor_email, action, resource_type, resource_id, metadata, request_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    insertAudit.run(crypto.randomUUID(), orgAcmeId, acmeOwnerId, 'owner@acme.io', 'ORG_POLICY_UPDATED', 'organization', orgAcmeId, JSON.stringify({ mfaRequired: true }), 'req-seed-001', '2026-11-27T09:12:00.000Z');
    insertAudit.run(crypto.randomUUID(), orgAcmeId, acmeOwnerId, 'owner@acme.io', 'INVITATION_CREATED', 'invitation', 'inv-acme-001', JSON.stringify({ email: 'hannah.wu@acme.io', role: 'project_manager' }), 'req-seed-002', '2026-11-28T10:15:00.000Z');
    insertAudit.run(crypto.randomUUID(), orgAcmeId, acmePmId, 'pm@acme.io', 'PROJECT_CREATED', 'project', 'prj-acme-002', JSON.stringify({ projectKey: 'OBS' }), 'req-seed-003', '2026-11-29T11:30:00.000Z');
    insertAudit.run(crypto.randomUUID(), orgNorthstarId, nsOwnerId, 'owner@northstar.io', 'INVITATION_CREATED', 'invitation', 'inv-ns-001', JSON.stringify({ email: 'nina.patel@northstar.io', role: 'auditor' }), 'req-seed-004', '2026-12-01T09:00:00.000Z');
    insertAudit.run(crypto.randomUUID(), null, platformAdminId, 'admin@worksphere.io', 'PLATFORM_BASELINE_VERIFIED', 'platform', 'worksphere', JSON.stringify({ tenantsActive: 2 }), 'req-seed-005', '2026-12-02T08:00:00.000Z');
  });
}
