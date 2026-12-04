import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../app';
import { loadConfig, type AppConfig } from '../config/env';
import { createDatabase, type SqliteDb } from '../db/sqlite';
import { signWebhookHeader } from '../services/integrationsService';
import { recoverStaleProcessingJobs } from '../services/queueService';
import { subscribeToOrgRealtime } from '../services/realtimeService';

describe('Assessments 07 & 08 — Realtime SSE, Queues, Retries, DLQ, Recovery & Integrations', () => {
  let db: SqliteDb;
  let app: Express;
  let config: AppConfig;

  beforeEach(() => {
    config = {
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

  it('enqueues idempotent jobs, processes overdue reminders, and handles DLQ retry + worker recovery', async () => {
    const owner = await signIn('owner@bharatcloud.in');
    const member = await signIn('member@bharatcloud.in');
    const nakOwner = await signIn('owner@nakshatra.in');

    // Enqueue with idempotency key twice -> second call deduplicates (200)
    const first = await request(app)
      .post('/api/v1/jobs')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        jobType: 'notification.dispatch',
        idempotencyKey: 'notif-key-001',
        payload: { title: 'Sprint Alert', message: 'Check release checklist.' },
      });
    expect(first.status).toBe(201);
    expect(first.body.data.deduplicated).toBe(false);

    const dup = await request(app)
      .post('/api/v1/jobs')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        jobType: 'notification.dispatch',
        idempotencyKey: 'notif-key-001',
        payload: { title: 'Sprint Alert', message: 'Check release checklist.' },
      });
    expect(dup.status).toBe(200);
    expect(dup.body.data.deduplicated).toBe(true);
    expect(dup.body.data.job.id).toBe(first.body.data.job.id);

    // Enqueue failing job (maxAttempts=2) -> fails twice -> dead_letter
    const failing = await request(app)
      .post('/api/v1/jobs')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        jobType: 'analytics.snapshot',
        maxAttempts: 2,
        simulateFailure: true,
      });
    expect(failing.status).toBe(201);
    const failJobId = failing.body.data.job.id as string;

    // Team member cannot trigger queue processing -> 403
    const memberProcess = await request(app)
      .post('/api/v1/jobs/process')
      .set('Authorization', `Bearer ${member.accessToken}`);
    expect(memberProcess.status).toBe(403);

    // Process attempt 1 -> failing job backed off to pending with attempts=1, notif job completed
    const run1 = await request(app)
      .post('/api/v1/jobs/process')
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(run1.status).toBe(200);
    expect(run1.body.data.completed).toBeGreaterThanOrEqual(1);
    expect(run1.body.data.retried).toBe(1);

    // Move available_at to past so backoff window expires for attempt 2
    db.prepare('UPDATE background_jobs SET available_at = ? WHERE id = ?').run(
      '2020-01-01T00:00:00.000Z',
      failJobId,
    );
    const run2 = await request(app)
      .post('/api/v1/jobs/process')
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(run2.status).toBe(200);
    expect(run2.body.data.deadLettered).toBe(1);

    // Cross-tenant DLQ retry blocked (403 TENANT_FORBIDDEN)
    const crossRetry = await request(app)
      .post(`/api/v1/jobs/${failJobId}/retry`)
      .set('Authorization', `Bearer ${nakOwner.accessToken}`);
    expect(crossRetry.status).toBe(403);

    // Owner retries dead-letter job -> back to pending with attempts=0
    const retryOk = await request(app)
      .post(`/api/v1/jobs/${failJobId}/retry`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(retryOk.status).toBe(200);
    expect(retryOk.body.data.status).toBe('pending');
    expect(retryOk.body.data.attempts).toBe(0);

    // Worker restart recovery reclaims stale 'processing' lease safely
    db.prepare(
      `UPDATE background_jobs SET status = 'processing', locked_by = 'dead-worker', locked_at = '2020-01-01T00:00:00.000Z' WHERE id = ?`,
    ).run(failJobId);
    const recovered = recoverStaleProcessingJobs(db, '2025-01-01T00:00:00.000Z');
    expect(recovered.recovered).toBe(1);
    const jobRow = db.prepare('SELECT status, locked_by FROM background_jobs WHERE id = ?').get(failJobId) as {
      status: string;
      locked_by: string | null;
    };
    expect(jobRow.status).toBe('pending');
    expect(jobRow.locked_by).toBeNull();
  });

  it('isolates realtime workspace events by tenant organizationId and guards SSE endpoint', async () => {
    const unauthSse = await request(app).get('/api/v1/realtime/stream');
    expect(unauthSse.status).toBe(401);

    const bharatEvents: string[] = [];
    const nakEvents: string[] = [];
    const unsubA = subscribeToOrgRealtime('org-bharat-001', (m) => bharatEvents.push(m.summary));
    const unsubB = subscribeToOrgRealtime('org-nakshatra-002', (m) => nakEvents.push(m.summary));

    const pm = await signIn('pm@bharatcloud.in');
    const createdTask = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${pm.accessToken}`)
      .send({
        projectId: 'prj-bharat-001',
        title: 'Realtime SSE Verification Task',
        priority: 'high',
        dueDate: '2026-12-20',
      });
    expect(createdTask.status).toBe(201);

    expect(bharatEvents.some((s) => s.includes('Realtime SSE Verification Task'))).toBe(true);
    expect(nakEvents).toHaveLength(0);

    unsubA();
    unsubB();
  });

  it('verifies webhook HMAC signatures, prevents duplicate event replay, and protects integrations/storage/calendar', async () => {
    const owner = await signIn('owner@bharatcloud.in');
    const member = await signIn('member@bharatcloud.in');

    // Outbound email RBAC + validation + dispatch
    const memberEmail = await request(app)
      .post('/api/v1/integrations/emails')
      .set('Authorization', `Bearer ${member.accessToken}`)
      .send({ recipientEmail: 'a@b.in', subject: 'Hi', message: 'Hello world' });
    expect(memberEmail.status).toBe(403);

    const badEmail = await request(app)
      .post('/api/v1/integrations/emails')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ recipientEmail: 'not-an-email', subject: 'Hi', message: 'ok' });
    expect(badEmail.status).toBe(400);

    const sentEmail = await request(app)
      .post('/api/v1/integrations/emails')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        recipientEmail: 'member@bharatcloud.in',
        subject: 'Deployment checklist',
        message: 'Please review the release sign-off tasks before 5 PM.',
      });
    expect(sentEmail.status).toBe(201);
    expect(sentEmail.body.data.status).toBe('sent');

    // Presigned storage URL + cross-tenant boundary
    const presignOk = await request(app)
      .post('/api/v1/integrations/storage/presign')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ taskId: 'tsk-bharat-001', fileName: 'design-spec.pdf', mimeType: 'application/pdf' });
    expect(presignOk.status).toBe(201);
    expect(presignOk.body.data.uploadUrl).toContain('sig=');

    const presignCross = await request(app)
      .post('/api/v1/integrations/storage/presign')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ taskId: 'tsk-nak-001', fileName: 'leak.pdf', mimeType: 'application/pdf' });
    expect(presignCross.status).toBe(403);

    // Calendar ICS export isolated to tenant
    const icsRes = await request(app)
      .get('/api/v1/integrations/calendar.ics')
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(icsRes.status).toBe(200);
    expect(icsRes.text).toContain('BEGIN:VCALENDAR');
    expect(icsRes.text).toContain('WEB');
    expect(icsRes.text).not.toContain('Clinic Appointment');

    // Outbound webhook secret hidden on listing
    const whRes = await request(app)
      .post('/api/v1/integrations/webhooks')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ targetUrl: 'https://hooks.bharatcloud.in/worksphere', eventTypes: ['task.updated'] });
    expect(whRes.status).toBe(201);
    expect(whRes.body.data.signingSecret).toMatch(/^whsec_/);

    const overviewRes = await request(app)
      .get('/api/v1/integrations/overview')
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body.data.webhooks[0].signingSecret).toBeUndefined();
    expect(overviewRes.body.data.webhooks[0].secretHash).toBeUndefined();

    // Inbound billing webhook signature verification & idempotent replay
    const webhookBody = JSON.stringify({
      id: 'evt_stripe_replay_001',
      provider: 'stripe-sandbox',
      type: 'subscription.updated',
      data: {
        organizationId: 'org-nakshatra-002',
        plan: 'enterprise',
        status: 'active',
      },
    });

    // Forged signature rejected with 401
    const badSig = await request(app)
      .post('/api/v1/integrations/webhooks/billing')
      .set('Content-Type', 'application/json')
      .set('X-WorkSphere-Signature', 't=9999999999,v1=deadbeef')
      .send(webhookBody);
    expect(badSig.status).toBe(401);

    // Valid signature applies plan update once
    const validSig = signWebhookHeader(webhookBody, config.webhookSigningSecret);
    const webhookOk = await request(app)
      .post('/api/v1/integrations/webhooks/billing')
      .set('Content-Type', 'application/json')
      .set('X-WorkSphere-Signature', validSig)
      .send(webhookBody);
    expect(webhookOk.status).toBe(200);
    expect(webhookOk.body.data.duplicate).toBe(false);

    const orgRow = db
      .prepare('SELECT plan FROM organizations WHERE id = ?')
      .get('org-nakshatra-002') as { plan: string };
    expect(orgRow.plan).toBe('enterprise');

    // Duplicate delivery returns duplicate=true idempotently
    const webhookDup = await request(app)
      .post('/api/v1/integrations/webhooks/billing')
      .set('Content-Type', 'application/json')
      .set('X-WorkSphere-Signature', validSig)
      .send(webhookBody);
    expect(webhookDup.status).toBe(200);
    expect(webhookDup.body.data.duplicate).toBe(true);
  });

  it('serves tenant-scoped analytics summary and CSV activity export', async () => {
    const pm = await signIn('pm@bharatcloud.in');

    const summary = await request(app)
      .get('/api/v1/analytics/summary')
      .set('Authorization', `Bearer ${pm.accessToken}`);
    expect(summary.status).toBe(200);
    expect(summary.body.data.organizationId).toBe('org-bharat-001');
    expect(summary.body.data.delivery.total_tasks).toBeGreaterThan(0);

    const csvRes = await request(app)
      .get('/api/v1/analytics/export.csv')
      .set('Authorization', `Bearer ${pm.accessToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain('organization_id,project_key,task_id');
    expect(csvRes.text).toContain('org-bharat-001');
    expect(csvRes.text).not.toContain('org-nakshatra-002');
  });
});
