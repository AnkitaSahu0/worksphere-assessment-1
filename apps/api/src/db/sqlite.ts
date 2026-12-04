import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { runSqliteMigrations } from './migrator';
import { hashPassword } from './password';

export type SqliteDb = DatabaseSync;

const MIGRATIONS: Array<{ version: string; name: string; sql: string }> = [
  {
    version: '001',
    name: '001_initial_schema.sql',
    sql: `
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

CREATE TABLE IF NOT EXISTS memberships (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (
    role IN ('organization_owner', 'project_manager', 'team_member', 'auditor')
  ),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  invited_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  joined_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (organization_id, user_id),
  UNIQUE (organization_id, id)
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

CREATE TABLE IF NOT EXISTS teams (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  lead_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (organization_id, name),
  UNIQUE (organization_id, id)
);

CREATE TABLE IF NOT EXISTS team_members (
  team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  added_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (team_id, user_id)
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
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (organization_id, project_key),
  UNIQUE (organization_id, id)
);

CREATE TABLE IF NOT EXISTS milestones (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'completed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'in_review', 'done')),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  assignee_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  due_date TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id, task_id) REFERENCES tasks(organization_id, id) ON DELETE CASCADE
);
`,
  },
  {
    version: '002',
    name: '002_attachments_concurrency_and_audit.sql',
    sql: `
CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL,
  uploaded_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 26214400),
  checksum_sha256 TEXT NOT NULL CHECK (length(checksum_sha256) = 64),
  storage_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (organization_id, task_id, checksum_sha256),
  FOREIGN KEY (organization_id, task_id) REFERENCES tasks(organization_id, id) ON DELETE CASCADE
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

CREATE TABLE IF NOT EXISTS activity_events (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  actor_name TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  response_status INTEGER NOT NULL,
  response_body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (actor_id, idempotency_key, method, path)
);

CREATE INDEX IF NOT EXISTS idx_users_org_role ON users(organization_id, role);
CREATE INDEX IF NOT EXISTS idx_memberships_user ON memberships(user_id, status);
CREATE INDEX IF NOT EXISTS idx_projects_org_status ON projects(organization_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_org_project ON tasks(organization_id, project_id);
CREATE INDEX IF NOT EXISTS idx_tasks_assignee ON tasks(organization_id, assignee_id, status);
CREATE INDEX IF NOT EXISTS idx_milestones_org_project ON milestones(organization_id, project_id);
CREATE INDEX IF NOT EXISTS idx_comments_org_task ON comments(organization_id, task_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_attachments_org_task ON attachments(organization_id, task_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_org_created ON audit_logs(organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_org_created ON activity_events(organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_idempotency_created ON idempotency_keys(created_at);
`,
  },
  {
    version: '003',
    name: '003_auth_sessions_and_revocation.sql',
    sql: `
ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE refresh_tokens ADD COLUMN family_id TEXT;
ALTER TABLE refresh_tokens ADD COLUMN user_agent TEXT NOT NULL DEFAULT '';
ALTER TABLE refresh_tokens ADD COLUMN ip_address TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS revoked_access_tokens (
  jti TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS login_attempts (
  email TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  locked_until TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_refresh_family ON refresh_tokens(family_id, revoked_at);
CREATE INDEX IF NOT EXISTS idx_revoked_jti_exp ON revoked_access_tokens(expires_at);
`,
  },
  {
    version: '004',
    name: '004_queues_realtime_and_integrations.sql',
    sql: `
CREATE TABLE IF NOT EXISTS background_jobs (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id) ON DELETE CASCADE,
  job_type TEXT NOT NULL CHECK (job_type IN ('notification.dispatch', 'reminder.overdue', 'analytics.snapshot', 'webhook.deliver', 'email.send')),
  payload TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'dead_letter')),
  idempotency_key TEXT UNIQUE,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 3 CHECK (max_attempts >= 1 AND max_attempts <= 10),
  available_at TEXT NOT NULL DEFAULT (datetime('now')),
  locked_by TEXT,
  locked_at TEXT,
  last_error TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  event_type TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS outbound_emails (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id) ON DELETE CASCADE,
  recipient_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body_preview TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'resend-sandbox',
  provider_message_id TEXT,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  sent_at TEXT
);

CREATE TABLE IF NOT EXISTS webhook_endpoints (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  target_url TEXT NOT NULL,
  event_types TEXT NOT NULL DEFAULT 'task.updated,project.updated',
  secret_hash TEXT NOT NULL,
  secret_last4 TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS webhook_events (
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  organization_id TEXT REFERENCES organizations(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  payload TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'processed' CHECK (status IN ('processed', 'ignored')),
  received_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (provider, event_id)
);

CREATE TABLE IF NOT EXISTS subscriptions (
  organization_id TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'stripe-sandbox',
  provider_customer_id TEXT NOT NULL,
  provider_subscription_id TEXT NOT NULL,
  plan TEXT NOT NULL CHECK (plan IN ('starter', 'growth', 'enterprise')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'past_due', 'canceled')),
  current_period_end TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_jobs_poll ON background_jobs(status, available_at);
CREATE INDEX IF NOT EXISTS idx_jobs_org_created ON background_jobs(organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_emails_org_created ON outbound_emails(organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_webhooks_org ON webhook_endpoints(organization_id, status);
`,
  },
];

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
  db.exec('PRAGMA foreign_keys = ON;');
  runSqliteMigrations(db, MIGRATIONS);
  seedIfEmpty(db);
  return db;
}

export function seedIfEmpty(db: SqliteDb): void {
  const existing = db.prepare('SELECT COUNT(*) AS count FROM organizations').get() as { count: number };
  if (existing.count > 0) {
    return;
  }

  const defaultPassHash = hashPassword('WorkSphere!2026');

  const orgBharatId = 'org-bharat-001';
  const orgNakshatraId = 'org-nakshatra-002';

  const platformAdminId = 'usr-platform-001';
  const bharatOwnerId = 'usr-bharat-owner-001';
  const bharatPmId = 'usr-bharat-pm-001';
  const bharatMemberId = 'usr-bharat-member-001';
  const bharatMember2Id = 'usr-bharat-member-002';
  const bharatAuditorId = 'usr-bharat-auditor-001';

  const nakOwnerId = 'usr-nak-owner-001';
  const nakPmId = 'usr-nak-pm-001';
  const nakMemberId = 'usr-nak-member-001';

  withTransaction(db, () => {
    const insertOrg = db.prepare(
      'INSERT INTO organizations (id, name, slug, plan, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    insertOrg.run(
      orgBharatId,
      'BharatCloud Tech',
      'bharatcloud',
      'enterprise',
      'active',
      '2026-09-10T09:00:00.000Z',
      '2026-09-10T09:00:00.000Z',
    );
    insertOrg.run(
      orgNakshatraId,
      'Nakshatra Health',
      'nakshatra-health',
      'growth',
      'active',
      '2026-10-02T14:30:00.000Z',
      '2026-10-02T14:30:00.000Z',
    );

    const insertUser = db.prepare(
      'INSERT INTO users (id, organization_id, email, full_name, password_hash, role, status, job_title, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    insertUser.run(
      platformAdminId,
      null,
      'admin@worksphere.io',
      'Rajesh Sharma',
      defaultPassHash,
      'platform_admin',
      'active',
      'Platform Administrator',
      '2026-09-01T08:00:00.000Z',
    );

    insertUser.run(
      bharatOwnerId,
      orgBharatId,
      'owner@bharatcloud.in',
      'Ananya Iyer',
      defaultPassHash,
      'organization_owner',
      'active',
      'Head of Operations',
      '2026-09-10T09:05:00.000Z',
    );
    insertUser.run(
      bharatPmId,
      orgBharatId,
      'pm@bharatcloud.in',
      'Vikram Deshmukh',
      defaultPassHash,
      'project_manager',
      'active',
      'Project Delivery Manager',
      '2026-09-11T10:00:00.000Z',
    );
    insertUser.run(
      bharatMemberId,
      orgBharatId,
      'member@bharatcloud.in',
      'Priya Nair',
      defaultPassHash,
      'team_member',
      'active',
      'Software Engineer',
      '2026-09-12T11:20:00.000Z',
    );
    insertUser.run(
      bharatMember2Id,
      orgBharatId,
      'rohan@bharatcloud.in',
      'Rohan Kulkarni',
      defaultPassHash,
      'team_member',
      'active',
      'Frontend Developer',
      '2026-09-15T13:10:00.000Z',
    );
    insertUser.run(
      bharatAuditorId,
      orgBharatId,
      'auditor@bharatcloud.in',
      'Siddharth Verma',
      defaultPassHash,
      'auditor',
      'active',
      'Compliance Auditor',
      '2026-09-18T16:00:00.000Z',
    );

    insertUser.run(
      nakOwnerId,
      orgNakshatraId,
      'owner@nakshatra.in',
      'Kavita Joshi',
      defaultPassHash,
      'organization_owner',
      'active',
      'Operations Director',
      '2026-10-02T14:35:00.000Z',
    );
    insertUser.run(
      nakPmId,
      orgNakshatraId,
      'pm@nakshatra.in',
      'Aditya Rao',
      defaultPassHash,
      'project_manager',
      'active',
      'Program Lead',
      '2026-10-03T09:15:00.000Z',
    );
    insertUser.run(
      nakMemberId,
      orgNakshatraId,
      'member@nakshatra.in',
      'Sneha Patel',
      defaultPassHash,
      'team_member',
      'active',
      'Data Analyst',
      '2026-10-04T12:00:00.000Z',
    );

    const insertMembership = db.prepare(
      'INSERT INTO memberships (id, organization_id, user_id, role, status, invited_by, joined_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    insertMembership.run('mem-bharat-001', orgBharatId, bharatOwnerId, 'organization_owner', 'active', null, '2026-09-10T09:05:00.000Z');
    insertMembership.run('mem-bharat-002', orgBharatId, bharatPmId, 'project_manager', 'active', bharatOwnerId, '2026-09-11T10:00:00.000Z');
    insertMembership.run('mem-bharat-003', orgBharatId, bharatMemberId, 'team_member', 'active', bharatOwnerId, '2026-09-12T11:20:00.000Z');
    insertMembership.run('mem-bharat-004', orgBharatId, bharatMember2Id, 'team_member', 'active', bharatOwnerId, '2026-09-15T13:10:00.000Z');
    insertMembership.run('mem-bharat-005', orgBharatId, bharatAuditorId, 'auditor', 'active', bharatOwnerId, '2026-09-18T16:00:00.000Z');
    insertMembership.run('mem-nak-001', orgNakshatraId, nakOwnerId, 'organization_owner', 'active', null, '2026-10-02T14:35:00.000Z');
    insertMembership.run('mem-nak-002', orgNakshatraId, nakPmId, 'project_manager', 'active', nakOwnerId, '2026-10-03T09:15:00.000Z');
    insertMembership.run('mem-nak-003', orgNakshatraId, nakMemberId, 'team_member', 'active', nakOwnerId, '2026-10-04T12:00:00.000Z');

    const insertInvite = db.prepare(
      'INSERT INTO invitations (id, organization_id, email, full_name, role, invited_by, status, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    insertInvite.run(
      'inv-bharat-001',
      orgBharatId,
      'meera.krishnan@bharatcloud.in',
      'Meera Krishnan',
      'project_manager',
      bharatOwnerId,
      'pending',
      '2026-12-20T00:00:00.000Z',
      '2026-11-28T10:15:00.000Z',
    );
    insertInvite.run(
      'inv-bharat-002',
      orgBharatId,
      'arjun.malhotra@bharatcloud.in',
      'Arjun Malhotra',
      'team_member',
      bharatOwnerId,
      'pending',
      '2026-12-22T00:00:00.000Z',
      '2026-11-30T14:40:00.000Z',
    );
    insertInvite.run(
      'inv-nak-001',
      orgNakshatraId,
      'karthik.reddy@nakshatra.in',
      'Karthik Reddy',
      'auditor',
      nakOwnerId,
      'pending',
      '2026-12-25T00:00:00.000Z',
      '2026-12-01T09:00:00.000Z',
    );

    const insertProject = db.prepare(
      'INSERT INTO projects (id, organization_id, project_key, name, description, status, lead_user_id, target_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    insertProject.run(
      'prj-bharat-001',
      orgBharatId,
      'WEB',
      'Customer Portal Redesign',
      'Refresh the client dashboard, navigation flow, and mobile layout for easier daily use.',
      'active',
      bharatPmId,
      '2026-12-28',
      '2026-10-15T09:00:00.000Z',
      '2026-12-01T10:00:00.000Z',
    );
    insertProject.run(
      'prj-bharat-002',
      orgBharatId,
      'OPS',
      'Automated Approval Workflows',
      'Set up automatic task reminders and approval rules for project managers and team leads.',
      'at_risk',
      bharatPmId,
      '2026-12-18',
      '2026-11-01T11:30:00.000Z',
      '2026-12-02T08:45:00.000Z',
    );
    insertProject.run(
      'prj-bharat-003',
      orgBharatId,
      'RPT',
      'Quarterly Team Performance Report',
      'Prepare monthly delivery progress summaries and team workload reports for leadership.',
      'planning',
      bharatOwnerId,
      '2027-01-30',
      '2026-11-20T15:00:00.000Z',
      '2026-11-25T16:20:00.000Z',
    );
    insertProject.run(
      'prj-nak-001',
      orgNakshatraId,
      'CLINIC',
      'Clinic Appointment Scheduler',
      'Coordinate clinic booking milestones, patient intake checklists, and staff schedules.',
      'active',
      nakPmId,
      '2027-01-15',
      '2026-10-18T10:00:00.000Z',
      '2026-11-29T13:10:00.000Z',
    );

    const insertTask = db.prepare(
      'INSERT INTO tasks (id, organization_id, project_id, title, description, status, priority, assignee_id, due_date, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    insertTask.run(
      'tsk-bharat-001',
      orgBharatId,
      'prj-bharat-001',
      'Create responsive mobile navigation menu',
      'Make sure the sidebar menu opens and closes smoothly on mobile phones and tablets.',
      'in_progress',
      'urgent',
      bharatMemberId,
      '2026-12-08',
      bharatPmId,
      '2026-11-18T09:00:00.000Z',
      '2026-12-01T11:00:00.000Z',
    );
    insertTask.run(
      'tsk-bharat-002',
      orgBharatId,
      'prj-bharat-001',
      'Update project summary cards on dashboard',
      'Show active project counts, progress bars, and target dates clearly on the home page.',
      'in_review',
      'high',
      bharatMember2Id,
      '2026-12-06',
      bharatPmId,
      '2026-11-19T14:00:00.000Z',
      '2026-12-02T09:30:00.000Z',
    );
    insertTask.run(
      'tsk-bharat-003',
      orgBharatId,
      'prj-bharat-001',
      'Finalize onboarding welcome screens',
      'Review welcome text and quick-start buttons with the product design team.',
      'done',
      'high',
      bharatMemberId,
      '2026-12-01',
      bharatPmId,
      '2026-11-12T08:30:00.000Z',
      '2026-11-30T17:15:00.000Z',
    );
    insertTask.run(
      'tsk-bharat-004',
      orgBharatId,
      'prj-bharat-002',
      'Set up weekly deadline reminder emails',
      'Send a reminder notification to task assignees two days before the due date.',
      'todo',
      'high',
      bharatMemberId,
      '2026-12-12',
      bharatPmId,
      '2026-11-24T10:00:00.000Z',
      '2026-11-24T10:00:00.000Z',
    );
    insertTask.run(
      'tsk-bharat-005',
      orgBharatId,
      'prj-bharat-002',
      'Verify role permissions for report exports',
      'Ensure only organization owners and auditors can download team audit reports.',
      'in_progress',
      'medium',
      bharatMember2Id,
      '2026-12-14',
      bharatOwnerId,
      '2026-11-26T12:20:00.000Z',
      '2026-12-01T15:10:00.000Z',
    );
    insertTask.run(
      'tsk-bharat-006',
      orgBharatId,
      'prj-bharat-003',
      'Prepare Q4 task completion summary template',
      'Group completed tasks by project and team member for the quarterly review.',
      'todo',
      'low',
      bharatMemberId,
      '2027-01-10',
      bharatOwnerId,
      '2026-11-28T09:45:00.000Z',
      '2026-11-28T09:45:00.000Z',
    );
    insertTask.run(
      'tsk-nak-001',
      orgNakshatraId,
      'prj-nak-001',
      'Review daily clinic slot allocation sheet',
      'Check morning and evening doctor appointment slots across all three branches.',
      'in_progress',
      'high',
      nakMemberId,
      '2026-12-15',
      nakPmId,
      '2026-11-20T11:00:00.000Z',
      '2026-12-01T10:00:00.000Z',
    );

    const insertAudit = db.prepare(
      'INSERT INTO audit_logs (id, organization_id, actor_id, actor_email, action, resource_type, resource_id, metadata, request_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    insertAudit.run(
      crypto.randomUUID(),
      orgBharatId,
      bharatOwnerId,
      'owner@bharatcloud.in',
      'ORG_SETTINGS_UPDATED',
      'organization',
      orgBharatId,
      JSON.stringify({ twoFactorRequired: true }),
      'req-seed-001',
      '2026-11-27T09:12:00.000Z',
    );
    insertAudit.run(
      crypto.randomUUID(),
      orgBharatId,
      bharatOwnerId,
      'owner@bharatcloud.in',
      'INVITATION_CREATED',
      'invitation',
      'inv-bharat-001',
      JSON.stringify({ email: 'meera.krishnan@bharatcloud.in', role: 'project_manager' }),
      'req-seed-002',
      '2026-11-28T10:15:00.000Z',
    );
    insertAudit.run(
      crypto.randomUUID(),
      orgBharatId,
      bharatPmId,
      'pm@bharatcloud.in',
      'PROJECT_CREATED',
      'project',
      'prj-bharat-002',
      JSON.stringify({ projectKey: 'OPS' }),
      'req-seed-003',
      '2026-11-29T11:30:00.000Z',
    );
    insertAudit.run(
      crypto.randomUUID(),
      orgNakshatraId,
      nakOwnerId,
      'owner@nakshatra.in',
      'INVITATION_CREATED',
      'invitation',
      'inv-nak-001',
      JSON.stringify({ email: 'karthik.reddy@nakshatra.in', role: 'auditor' }),
      'req-seed-004',
      '2026-12-01T09:00:00.000Z',
    );
    insertAudit.run(
      crypto.randomUUID(),
      null,
      platformAdminId,
      'admin@worksphere.io',
      'ORGANIZATION_HEALTH_CHECKED',
      'platform',
      'worksphere',
      JSON.stringify({ activeOrganizations: 2 }),
      'req-seed-005',
      '2026-12-02T08:00:00.000Z',
    );

    const insertTeam = db.prepare(
      'INSERT INTO teams (id, organization_id, name, description, lead_user_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    insertTeam.run(
      'team-bharat-001',
      orgBharatId,
      'Product Engineering',
      'Builds customer portal features, dashboards, and mobile layouts.',
      bharatPmId,
      '2026-09-20T09:00:00.000Z',
      '2026-09-20T09:00:00.000Z',
    );
    insertTeam.run(
      'team-bharat-002',
      orgBharatId,
      'Operations & Delivery',
      'Manages workflow automation rules, reporting, and client onboarding.',
      bharatOwnerId,
      '2026-09-22T11:00:00.000Z',
      '2026-09-22T11:00:00.000Z',
    );
    insertTeam.run(
      'team-nak-001',
      orgNakshatraId,
      'Clinic Systems Team',
      'Coordinates branch appointment schedules and patient intake tracking.',
      nakPmId,
      '2026-10-05T10:00:00.000Z',
      '2026-10-05T10:00:00.000Z',
    );

    const insertTeamMember = db.prepare(
      'INSERT INTO team_members (team_id, user_id, added_at) VALUES (?, ?, ?)',
    );
    insertTeamMember.run('team-bharat-001', bharatPmId, '2026-09-20T09:00:00.000Z');
    insertTeamMember.run('team-bharat-001', bharatMemberId, '2026-09-20T09:05:00.000Z');
    insertTeamMember.run('team-bharat-001', bharatMember2Id, '2026-09-20T09:10:00.000Z');
    insertTeamMember.run('team-bharat-002', bharatOwnerId, '2026-09-22T11:00:00.000Z');
    insertTeamMember.run('team-bharat-002', bharatPmId, '2026-09-22T11:05:00.000Z');
    insertTeamMember.run('team-nak-001', nakPmId, '2026-10-05T10:00:00.000Z');
    insertTeamMember.run('team-nak-001', nakMemberId, '2026-10-05T10:05:00.000Z');

    const insertMilestone = db.prepare(
      'INSERT INTO milestones (id, organization_id, project_id, title, description, due_date, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    insertMilestone.run(
      'ms-bharat-001',
      orgBharatId,
      'prj-bharat-001',
      'Phase 1: Navigation & Welcome Screens',
      'Complete mobile drawer, role navigation, and onboarding welcome screens.',
      '2026-12-10',
      'in_progress',
      '2026-10-16T09:00:00.000Z',
      '2026-12-01T10:00:00.000Z',
    );
    insertMilestone.run(
      'ms-bharat-002',
      orgBharatId,
      'prj-bharat-001',
      'Phase 2: Dashboard Launch',
      'Publish updated project summary cards and team metrics to all clients.',
      '2026-12-28',
      'open',
      '2026-10-16T09:10:00.000Z',
      '2026-10-16T09:10:00.000Z',
    );
    insertMilestone.run(
      'ms-bharat-003',
      orgBharatId,
      'prj-bharat-002',
      'Automated Reminder Rollout',
      'Enable deadline email reminders for project teams.',
      '2026-12-18',
      'open',
      '2026-11-02T11:00:00.000Z',
      '2026-11-02T11:00:00.000Z',
    );
    insertMilestone.run(
      'ms-nak-001',
      orgNakshatraId,
      'prj-nak-001',
      'Branch Slot Review',
      'Verify morning and evening clinic booking schedules.',
      '2027-01-15',
      'in_progress',
      '2026-10-19T10:00:00.000Z',
      '2026-11-28T10:00:00.000Z',
    );

    const insertComment = db.prepare(
      'INSERT INTO comments (id, organization_id, task_id, author_id, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    insertComment.run(
      'cmt-bharat-001',
      orgBharatId,
      'tsk-bharat-001',
      bharatPmId,
      'Priya, please check that the sidebar drawer closes cleanly when pressing Escape on mobile.',
      '2026-11-29T10:15:00.000Z',
      '2026-11-29T10:15:00.000Z',
    );
    insertComment.run(
      'cmt-bharat-002',
      orgBharatId,
      'tsk-bharat-001',
      bharatMemberId,
      'Verified on phone and tablet widths. Testing keyboard focus states next.',
      '2026-11-30T14:20:00.000Z',
      '2026-11-30T14:20:00.000Z',
    );
    insertComment.run(
      'cmt-bharat-003',
      orgBharatId,
      'tsk-bharat-002',
      bharatMember2Id,
      'Updated the project progress bar and due date layout; ready for review.',
      '2026-12-02T09:35:00.000Z',
      '2026-12-02T09:35:00.000Z',
    );
    insertComment.run(
      'cmt-nak-001',
      orgNakshatraId,
      'tsk-nak-001',
      nakPmId,
      'Sneha, please share the updated branch slot count before Friday.',
      '2026-12-01T11:00:00.000Z',
      '2026-12-01T11:00:00.000Z',
    );

    const insertAttachment = db.prepare(
      `INSERT INTO attachments (id, organization_id, task_id, uploaded_by, file_name, mime_type, size_bytes, checksum_sha256, storage_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    insertAttachment.run(
      'att-bharat-001',
      orgBharatId,
      'tsk-bharat-001',
      bharatMemberId,
      'mobile-drawer-checklist.pdf',
      'application/pdf',
      184320,
      'a'.repeat(64),
      'org-bharat-001/tsk-bharat-001/mobile-drawer-checklist.pdf',
      '2026-11-30T14:25:00.000Z',
    );
    insertAttachment.run(
      'att-nak-001',
      orgNakshatraId,
      'tsk-nak-001',
      nakMemberId,
      'clinic-slot-schedule.csv',
      'text/csv',
      42100,
      'b'.repeat(64),
      'org-nakshatra-002/tsk-nak-001/clinic-slot-schedule.csv',
      '2026-12-01T12:10:00.000Z',
    );

    const insertActivity = db.prepare(
      'INSERT INTO activity_events (id, organization_id, actor_id, actor_name, entity_type, entity_id, event_type, summary, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    insertActivity.run(
      'act-bharat-001',
      orgBharatId,
      bharatPmId,
      'Vikram Deshmukh',
      'project',
      'prj-bharat-001',
      'project.created',
      'Created project Customer Portal Redesign (WEB)',
      '2026-10-15T09:00:00.000Z',
    );
    insertActivity.run(
      'act-bharat-002',
      orgBharatId,
      bharatOwnerId,
      'Ananya Iyer',
      'team',
      'team-bharat-001',
      'team.created',
      'Created team Product Engineering with 3 members',
      '2026-09-20T09:00:00.000Z',
    );
    insertActivity.run(
      'act-bharat-003',
      orgBharatId,
      bharatMemberId,
      'Priya Nair',
      'task',
      'tsk-bharat-003',
      'task.completed',
      'Completed task Finalize onboarding welcome screens',
      '2026-11-30T17:15:00.000Z',
    );
    insertActivity.run(
      'act-bharat-004',
      orgBharatId,
      bharatMember2Id,
      'Rohan Kulkarni',
      'comment',
      'tsk-bharat-002',
      'comment.created',
      'Commented on Update project summary cards on dashboard',
      '2026-12-02T09:35:00.000Z',
    );
    insertActivity.run(
      'act-nak-001',
      orgNakshatraId,
      nakPmId,
      'Aditya Rao',
      'project',
      'prj-nak-001',
      'project.created',
      'Created project Clinic Appointment Scheduler (CLINIC)',
      '2026-10-18T10:00:00.000Z',
    );

    const insertSubscription = db.prepare(
      `INSERT INTO subscriptions (organization_id, provider, provider_customer_id, provider_subscription_id, plan, status, current_period_end, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    insertSubscription.run(
      orgBharatId,
      'stripe-sandbox',
      'cus_bharat_001',
      'sub_bharat_001',
      'enterprise',
      'active',
      '2027-09-10T09:00:00.000Z',
      '2026-09-10T09:00:00.000Z',
    );
    insertSubscription.run(
      orgNakshatraId,
      'stripe-sandbox',
      'cus_nak_002',
      'sub_nak_002',
      'growth',
      'active',
      '2027-10-02T14:30:00.000Z',
      '2026-10-02T14:30:00.000Z',
    );

    const insertNotification = db.prepare(
      `INSERT INTO notifications (id, organization_id, user_id, title, message, event_type, resource_type, resource_id, read_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    insertNotification.run(
      'ntf-bharat-001',
      orgBharatId,
      bharatOwnerId,
      'Overdue reminder scan complete',
      'Automated reminder sweep checked upcoming sprint tasks for BharatCloud Tech.',
      'reminder.overdue',
      'organization',
      orgBharatId,
      null,
      '2026-12-03T08:00:00.000Z',
    );
    insertNotification.run(
      'ntf-bharat-002',
      orgBharatId,
      bharatMemberId,
      'New task comment',
      'Vikram Deshmukh commented on Build responsive navigation drawer.',
      'comment.created',
      'task',
      'tsk-bharat-001',
      null,
      '2026-11-29T10:15:00.000Z',
    );

    const insertEmail = db.prepare(
      `INSERT INTO outbound_emails (id, organization_id, recipient_email, subject, body_preview, provider, provider_message_id, status, created_at, sent_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    insertEmail.run(
      'eml-bharat-001',
      orgBharatId,
      'pm@bharatcloud.in',
      'WorkSphere Daily Digest — BharatCloud Tech',
      'Summary of active tasks, milestones, and overdue deadline reminders.',
      'resend-sandbox',
      'msg_seed_bharat_001',
      'sent',
      '2026-12-03T07:30:00.000Z',
      '2026-12-03T07:30:02.000Z',
    );
  });
}
