import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createApp } from '../app';
import { loadConfig, type AppConfig } from '../config/env';
import { createDatabase, type SqliteDb } from '../db/sqlite';
import { enqueueBackgroundJob, processQueueBatch, recoverStaleProcessingJobs } from '../services/queueService';

describe('Assessment 15 — Incident Drills, Resilience & Domain Concurrency Challenge', () => {
  let db: SqliteDb;
  let config: AppConfig;

  beforeEach(() => {
    config = {
      ...loadConfig(),
      nodeEnv: 'test' as const,
      sqlitePath: ':memory:',
      cookieSecure: false,
      analyticsServiceUrl: 'http://127.0.0.1:19999', // Unreachable dependency for Drill 2
    };
    db = createDatabase(':memory:');
  });

  afterEach(() => {
    try {
      db.close();
    } catch {
      // ignore if closed in Drill 1
    }
  });

  async function signIn(app: ReturnType<typeof createApp>, email: string) {
    const res = await request(app).post('/api/v1/auth/login').send({ email, password: 'WorkSphere!2026' });
    expect(res.status).toBe(200);
    return res.body.data as {
      user: { id: string; role: string; organizationId: string | null };
      accessToken: string;
    };
  }

  it('Drill 1 & 2: handles closed/degraded database readiness safely and degrades analytics dependency outage cleanly', async () => {
    const app = createApp(config, db);
    const pm = await signIn(app, 'pm@bharatcloud.in');

    // Drill 2: Unreachable FastAPI analytics service gracefully degrades to local-fallback (200 OK)
    const fallbackRes = await request(app)
      .get('/api/v1/analytics/summary')
      .set('Authorization', `Bearer ${pm.accessToken}`);
    expect(fallbackRes.status).toBe(200);
    expect(fallbackRes.body.data.source).toBe('local-fallback');

    // Drill 1: Simulated DB failure during /ready returns safe error without stack trace or secret exposure
    db.close();
    const degradedReady = await request(app).get('/api/v1/ready');
    expect([500, 503]).toContain(degradedReady.status);
    expect(degradedReady.text).not.toContain('at Object.');
    expect(degradedReady.text).not.toContain('jwtAccessSecret');
  });

  it('Drill 3 & 4: prevents duplicate notifications on job retries/restarts and recovers DLQ after external email failure', async () => {
    const app = createApp(config, db);
    const owner = await signIn(app, 'owner@bharatcloud.in');

    // Drill 3: Duplicate job submission + stale worker crash recovery produces ZERO duplicate notifications
    const beforeCount = (
      db
        .prepare("SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = 'usr-bharat-owner-001'")
        .get() as { cnt: number }
    ).cnt;

    const job1 = enqueueBackgroundJob(db, {
      organizationId: 'org-bharat-001',
      jobType: 'notification.dispatch',
      idempotencyKey: 'drill-notif-idemp-001',
      payload: {
        userId: 'usr-bharat-owner-001',
        title: 'Incident Drill Notification',
        message: 'Must only be delivered once across retries.',
      },
    });
    const job1Dup = enqueueBackgroundJob(db, {
      organizationId: 'org-bharat-001',
      jobType: 'notification.dispatch',
      idempotencyKey: 'drill-notif-idemp-001',
      payload: { userId: 'usr-bharat-owner-001', title: 'Duplicate' },
    });
    expect(job1Dup.deduplicated).toBe(true);
    expect(job1Dup.job.id).toBe(job1.job.id);

    // Simulate worker crash holding processing lease
    db.prepare(
      `UPDATE background_jobs SET status = 'processing', locked_by = 'crashed-pod-1', locked_at = '2020-01-01T00:00:00.000Z' WHERE id = ?`,
    ).run(job1.job.id);
    const recovered = recoverStaleProcessingJobs(db, '2025-01-01T00:00:00.000Z');
    expect(recovered.recovered).toBe(1);

    const processed = processQueueBatch(db, { organizationId: 'org-bharat-001', limit: 5 });
    expect(processed.completed).toBe(1);

    const afterCount = (
      db
        .prepare("SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = 'usr-bharat-owner-001'")
        .get() as { cnt: number }
    ).cnt;
    expect(afterCount).toBe(beforeCount + 1);

    // Drill 4: External email provider failure -> backoff -> DLQ -> manual retry recovery succeeds
    const failingEmail = await request(app)
      .post('/api/v1/jobs')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        jobType: 'email.send',
        maxAttempts: 2,
        simulateFailure: true,
        payload: {
          recipientEmail: 'owner@bharatcloud.in',
          subject: 'Outage Alert',
          message: 'Test email failure recovery.',
        },
      });
    const emailJobId = failingEmail.body.data.job.id as string;

    processQueueBatch(db, { organizationId: 'org-bharat-001', limit: 10 });
    db.prepare('UPDATE background_jobs SET available_at = ? WHERE id = ?').run(
      '2020-01-01T00:00:00.000Z',
      emailJobId,
    );
    const dlqRun = processQueueBatch(db, { organizationId: 'org-bharat-001', limit: 10 });
    expect(dlqRun.deadLettered).toBe(1);

    // Fix upstream condition (clear simulateFailure) and retry DLQ via API
    db.prepare('UPDATE background_jobs SET payload = ? WHERE id = ?').run(
      JSON.stringify({
        recipientEmail: 'owner@bharatcloud.in',
        subject: 'Outage Alert Recovered',
        message: 'Email delivered after recovery.',
      }),
      emailJobId,
    );
    const retried = await request(app)
      .post(`/api/v1/jobs/${emailJobId}/retry`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(retried.status).toBe(200);

    const recoveredRun = processQueueBatch(db, { organizationId: 'org-bharat-001', limit: 10 });
    expect(recoveredRun.completed).toBe(1);
  });

  it('Drill 5 & 6 (Domain Challenge): prevents silent task overwrites, preserves full activity history, and blocks cross-tenant probing', async () => {
    const app = createApp(config, db);
    const owner = await signIn(app, 'owner@bharatcloud.in');
    const pm = await signIn(app, 'pm@bharatcloud.in');

    // Both users read the same task at initial version
    const initialList = await request(app)
      .get('/api/v1/tasks')
      .set('Authorization', `Bearer ${owner.accessToken}`);
    const target = initialList.body.data[0] as { id: string; version: number; status: string };

    // Two concurrent updates arrive nearly at the same time with the same expectedVersion
    const [resOwner, resPm] = await Promise.all([
      request(app)
        .patch(`/api/v1/tasks/${target.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ status: 'in_review', expectedVersion: target.version }),
      request(app)
        .patch(`/api/v1/tasks/${target.id}`)
        .set('Authorization', `Bearer ${pm.accessToken}`)
        .send({ status: 'done', expectedVersion: target.version }),
    ]);

    const statuses = [resOwner.status, resPm.status].sort();
    expect(statuses).toEqual([200, 409]);

    const loser = resOwner.status === 409 ? resOwner : resPm;
    expect(loser.body.error.code).toBe('CONCURRENCY_CONFLICT');

    // PM refreshes latest version and reapplies change safely
    const latestList = await request(app)
      .get('/api/v1/tasks')
      .set('Authorization', `Bearer ${pm.accessToken}`);
    const refreshedTask = (latestList.body.data as { id: string; version: number }[]).find(
      (t) => t.id === target.id,
    )!;
    expect(refreshedTask.version).toBe(target.version + 1);

    const retryWinner = await request(app)
      .patch(`/api/v1/tasks/${target.id}`)
      .set('Authorization', `Bearer ${pm.accessToken}`)
      .send({ status: 'done', expectedVersion: refreshedTask.version });
    expect(retryWinner.status).toBe(200);

    // Complete activity history preserved for BOTH successful transitions
    const activityRes = await request(app)
      .get(`/api/v1/activity?entityId=${target.id}&pageSize=20`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(activityRes.status).toBe(200);
    expect(activityRes.body.data.length).toBeGreaterThanOrEqual(2);

    // Drill 6: Cross-tenant probing with forged claims + cross-tenant ID blocked cleanly
    const forgedJwt = jwt.sign(
      {
        sub: 'usr-bharat-owner-001',
        email: 'owner@bharatcloud.in',
        role: 'organization_owner',
        organizationId: 'org-nakshatra-002',
        tv: 1,
        type: 'access',
      },
      config.jwtAccessSecret,
      { expiresIn: '5m' },
    );
    const crossProbe = await request(app)
      .get('/api/v1/projects/prj-nak-001')
      .set('Authorization', `Bearer ${forgedJwt}`);
    expect(crossProbe.status).toBe(403);
    expect(crossProbe.body.error.code).toBe('TENANT_FORBIDDEN');
  });
});
