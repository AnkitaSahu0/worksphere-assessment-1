import path from 'node:path';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../app';
import { loadConfig } from '../config/env';
import {
  getAppliedMigrations,
  loadMigrationFiles,
  runSqliteMigrations,
} from '../db/migrator';
import { createDatabase, type SqliteDb } from '../db/sqlite';

describe('Assessment 03 — Data Model, Migrations, Constraints, Concurrency & Attachments', () => {
  let db: SqliteDb;
  let app: Express;

  beforeEach(() => {
    const config = {
      ...loadConfig(),
      nodeEnv: 'test' as const,
      sqlitePath: ':memory:',
      cookieSecure: false,
    };
    db = createDatabase(':memory:');
    app = createApp(config, db);
  });

  afterEach(() => {
    db.close();
  });

  async function signIn(email: string, password = 'WorkSphere!2026') {
    const res = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(res.status).toBe(200);
    return res.body.data as {
      user: { id: string; role: string; organizationId: string | null };
      accessToken: string;
    };
  }

  it('tracks schema migrations with checksums and ships matching PostgreSQL migration files', () => {
    const applied = getAppliedMigrations(db);
    expect(applied.map((m) => m.version)).toEqual(['001', '002', '003', '004']);

    const pgMigrationsDir = path.resolve(__dirname, '../../../../db/postgres/migrations');
    const pgFiles = loadMigrationFiles(pgMigrationsDir);
    expect(pgFiles.map((f) => f.name)).toEqual([
      '001_initial_schema.sql',
      '002_attachments_concurrency_and_audit.sql',
      '003_auth_sessions_and_revocation.sql',
      '004_queues_realtime_and_integrations.sql',
    ]);

    // Checksum mismatch detection prevents silent schema drift
    expect(() =>
      runSqliteMigrations(db, [
        { version: '001', name: '001_initial_schema.sql', sql: 'SELECT 1;' },
      ]),
    ).toThrow(/checksum mismatch/i);
  });

  it('enforces normalized memberships, composite tenant foreign keys, and check constraints at the SQL layer', () => {
    const memberships = db
      .prepare('SELECT COUNT(*) AS count FROM memberships')
      .get() as { count: number };
    expect(memberships.count).toBe(8);

    // Duplicate membership (organization_id, user_id) is blocked by UNIQUE constraint
    expect(() =>
      db
        .prepare(
          `INSERT INTO memberships (id, organization_id, user_id, role, status)
           VALUES ('mem-dup', 'org-bharat-001', 'usr-bharat-member-001', 'team_member', 'active')`,
        )
        .run(),
    ).toThrow(/UNIQUE constraint failed/i);

    // Cross-tenant composite FK: task in BharatCloud referencing Nakshatra project is rejected by SQLite FK
    expect(() =>
      db
        .prepare(
          `INSERT INTO tasks (id, organization_id, project_id, title, due_date, created_by)
           VALUES ('tsk-bad-fk', 'org-bharat-001', 'prj-nak-001', 'Invalid cross-tenant FK', '2026-12-20', 'usr-bharat-pm-001')`,
        )
        .run(),
    ).toThrow(/FOREIGN KEY constraint failed/i);

    // CHECK constraint rejects zero-byte attachments
    expect(() =>
      db
        .prepare(
          `INSERT INTO attachments (id, organization_id, task_id, uploaded_by, file_name, mime_type, size_bytes, checksum_sha256, storage_key)
           VALUES ('att-bad', 'org-bharat-001', 'tsk-bharat-001', 'usr-bharat-member-001', 'empty.pdf', 'application/pdf', 0, '${'c'.repeat(64)}', 'bad/key')`,
        )
        .run(),
    ).toThrow(/CHECK constraint failed/i);
  });

  it('enforces optimistic concurrency control (409 CONCURRENCY_CONFLICT) on stale task updates', async () => {
    const pm = await signIn('pm@bharatcloud.in');

    // First update with expectedVersion=1 succeeds and bumps version to 2
    const first = await request(app)
      .patch('/api/v1/tasks/tsk-bharat-001')
      .set('Authorization', `Bearer ${pm.accessToken}`)
      .send({ status: 'in_review', expectedVersion: 1 });
    expect(first.status).toBe(200);
    expect(first.body.data.version).toBe(2);

    // Second concurrent update still using stale expectedVersion=1 fails cleanly with 409
    const stale = await request(app)
      .patch('/api/v1/tasks/tsk-bharat-001')
      .set('Authorization', `Bearer ${pm.accessToken}`)
      .send({ status: 'done', expectedVersion: 1 });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('CONCURRENCY_CONFLICT');
  });

  it('supports Idempotency-Key safe retries and rejects conflicting payloads with 409', async () => {
    const pm = await signIn('pm@bharatcloud.in');
    const payload = {
      projectId: 'prj-bharat-001',
      title: 'Idempotent task creation test',
      description: 'Should be inserted exactly once',
      status: 'todo',
      priority: 'medium',
      dueDate: '2026-12-29',
    };

    const first = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${pm.accessToken}`)
      .set('Idempotency-Key', 'req-task-create-001')
      .send(payload);
    expect(first.status).toBe(201);
    expect(first.headers['x-idempotent-replay']).toBeUndefined();

    // Retry with identical Idempotency-Key & payload replays cached 201 with same task ID
    const replay = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${pm.accessToken}`)
      .set('Idempotency-Key', 'req-task-create-001')
      .send(payload);
    expect(replay.status).toBe(201);
    expect(replay.headers['x-idempotent-replay']).toBe('true');
    expect(replay.body.data.id).toBe(first.body.data.id);

    // Same key with modified payload fails cleanly
    const conflictRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${pm.accessToken}`)
      .set('Idempotency-Key', 'req-task-create-001')
      .send({ ...payload, title: 'Different title with same key' });
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('manages task attachments with validation, duplicate checksum rejection, RBAC, and tenant isolation', async () => {
    const priya = await signIn('member@bharatcloud.in');
    const rohan = await signIn('rohan@bharatcloud.in');
    const auditor = await signIn('auditor@bharatcloud.in');
    const nakOwner = await signIn('owner@nakshatra.in');

    // Invalid input (bad SHA-256 & zero bytes) rejected with 400
    const badInput = await request(app)
      .post('/api/v1/tasks/tsk-bharat-001/attachments')
      .set('Authorization', `Bearer ${priya.accessToken}`)
      .send({
        fileName: 'report.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 0,
        checksumSha256: 'not-a-hash',
      });
    expect(badInput.status).toBe(400);

    // Auditor is read-only -> 403
    const auditorPost = await request(app)
      .post('/api/v1/tasks/tsk-bharat-001/attachments')
      .set('Authorization', `Bearer ${auditor.accessToken}`)
      .send({
        fileName: 'audit-note.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1024,
        checksumSha256: 'd'.repeat(64),
      });
    expect(auditorPost.status).toBe(403);

    // Main success path
    const created = await request(app)
      .post('/api/v1/tasks/tsk-bharat-001/attachments')
      .set('Authorization', `Bearer ${priya.accessToken}`)
      .send({
        fileName: 'ui-spec-v2.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 24576,
        checksumSha256: 'e'.repeat(64),
      });
    expect(created.status).toBe(201);
    const attachmentId = created.body.data.id as string;

    // Duplicate checksum on same task returns 409
    const duplicate = await request(app)
      .post('/api/v1/tasks/tsk-bharat-001/attachments')
      .set('Authorization', `Bearer ${priya.accessToken}`)
      .send({
        fileName: 'ui-spec-copy.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 24576,
        checksumSha256: 'e'.repeat(64),
      });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('DUPLICATE_ATTACHMENT');

    // Cross-tenant read blocked
    const crossRead = await request(app)
      .get('/api/v1/tasks/tsk-bharat-001/attachments')
      .set('Authorization', `Bearer ${nakOwner.accessToken}`);
    expect(crossRead.status).toBe(403);

    // Another member cannot delete Priya's attachment
    const rohanDelete = await request(app)
      .delete(`/api/v1/attachments/${attachmentId}`)
      .set('Authorization', `Bearer ${rohan.accessToken}`);
    expect(rohanDelete.status).toBe(403);

    // Priya deletes her own attachment
    const priyaDelete = await request(app)
      .delete(`/api/v1/attachments/${attachmentId}`)
      .set('Authorization', `Bearer ${priya.accessToken}`);
    expect(priyaDelete.status).toBe(200);

    // Failure path: nonexistent task
    const missingTask = await request(app)
      .get('/api/v1/tasks/tsk-nonexistent/attachments')
      .set('Authorization', `Bearer ${priya.accessToken}`);
    expect(missingTask.status).toBe(404);
  });
});
