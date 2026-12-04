import crypto from 'node:crypto';
import type { BackgroundJobDto, NotificationDto } from '@worksphere/shared';
import type { SqliteDb } from '../db/sqlite';
import { withTransaction } from '../db/sqlite';
import { conflict, forbidden, notFound } from '../utils/errors';
import { recordAuditLog } from './auditService';
import { emitOrgRealtimeEvent } from './realtimeService';

interface JobRow {
  id: string;
  organization_id: string | null;
  job_type: string;
  payload: string;
  status: 'pending' | 'processing' | 'completed' | 'dead_letter';
  idempotency_key: string | null;
  attempts: number;
  max_attempts: number;
  available_at: string;
  locked_by: string | null;
  locked_at: string | null;
  last_error: string | null;
  completed_at: string | null;
  created_at: string;
}

function toJobDto(row: JobRow): BackgroundJobDto {
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(row.payload || '{}') as Record<string, unknown>;
  } catch {
    parsed = {};
  }
  return {
    id: row.id,
    organizationId: row.organization_id,
    jobType: row.job_type,
    payload: parsed,
    status: row.status,
    idempotencyKey: row.idempotency_key,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    availableAt: row.available_at,
    lockedBy: row.locked_by,
    lockedAt: row.locked_at,
    lastError: row.last_error,
    completedAt: row.completed_at,
    createdAt: row.created_at,
  };
}

export function enqueueBackgroundJob(
  db: SqliteDb,
  input: {
    organizationId: string | null;
    jobType: string;
    payload: Record<string, unknown>;
    idempotencyKey?: string;
    maxAttempts?: number;
    availableAt?: string;
  },
): { job: BackgroundJobDto; deduplicated: boolean } {
  if (input.idempotencyKey) {
    const existing = db
      .prepare('SELECT * FROM background_jobs WHERE idempotency_key = ?')
      .get(input.idempotencyKey) as JobRow | undefined;
    if (existing) {
      return { job: toJobDto(existing), deduplicated: true };
    }
  }

  const id = `job-${crypto.randomUUID().slice(0, 10)}`;
  const now = new Date().toISOString();
  const availableAt = input.availableAt ?? now;
  const maxAttempts = Math.min(10, Math.max(1, input.maxAttempts ?? 3));

  db.prepare(
    `INSERT INTO background_jobs (id, organization_id, job_type, payload, status, idempotency_key, attempts, max_attempts, available_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'pending', ?, 0, ?, ?, ?, ?)`,
  ).run(
    id,
    input.organizationId,
    input.jobType,
    JSON.stringify(input.payload ?? {}),
    input.idempotencyKey ?? null,
    maxAttempts,
    availableAt,
    now,
    now,
  );

  const created = db.prepare('SELECT * FROM background_jobs WHERE id = ?').get(id) as unknown as JobRow;
  return { job: toJobDto(created), deduplicated: false };
}

export function recoverStaleProcessingJobs(
  db: SqliteDb,
  staleBeforeIso?: string,
): { recovered: number; deadLettered: number } {
  const cutoff = staleBeforeIso ?? new Date(Date.now() - 60_000).toISOString();
  const now = new Date().toISOString();

  return withTransaction(db, () => {
    const dlqRes = db
      .prepare(
        `UPDATE background_jobs
         SET status = 'dead_letter',
             locked_by = NULL,
             locked_at = NULL,
             last_error = COALESCE(last_error, 'Worker restart recovery exhausted max_attempts'),
             updated_at = ?
         WHERE status = 'processing' AND locked_at <= ? AND attempts >= max_attempts`,
      )
      .run(now, cutoff);

    const recoverRes = db
      .prepare(
        `UPDATE background_jobs
         SET status = 'pending',
             locked_by = NULL,
             locked_at = NULL,
             available_at = ?,
             last_error = 'Recovered orphaned processing lease after worker restart',
             updated_at = ?
         WHERE status = 'processing' AND locked_at <= ? AND attempts < max_attempts`,
      )
      .run(now, now, cutoff);

    return {
      recovered: Number(recoverRes.changes),
      deadLettered: Number(dlqRes.changes),
    };
  });
}

function executeJobHandler(db: SqliteDb, row: JobRow, workerId: string): void {
  const payload = JSON.parse(row.payload || '{}') as Record<string, unknown>;
  if (payload.simulateFailure === true) {
    throw new Error('Simulated downstream worker failure');
  }

  const now = new Date().toISOString();

  if (row.job_type === 'notification.dispatch' && row.organization_id) {
    const targetUserId = typeof payload.userId === 'string' ? payload.userId : null;
    const recipientIds = targetUserId
      ? [{ id: targetUserId }]
      : (db
          .prepare("SELECT id FROM users WHERE organization_id = ? AND status = 'active' LIMIT 5")
          .all(row.organization_id) as { id: string }[]);

    const insertNotif = db.prepare(
      `INSERT INTO notifications (id, organization_id, user_id, title, message, event_type, resource_type, resource_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const r of recipientIds) {
      insertNotif.run(
        `ntf-${crypto.randomUUID().slice(0, 8)}`,
        row.organization_id,
        r.id,
        String(payload.title ?? 'Workspace Notification'),
        String(payload.message ?? 'Background notification delivered.'),
        String(payload.eventType ?? 'notification.dispatch'),
        String(payload.resourceType ?? 'organization'),
        String(payload.resourceId ?? row.organization_id),
        now,
      );
    }
    emitOrgRealtimeEvent({
      organizationId: row.organization_id,
      eventType: 'notification.created',
      entityType: 'notification',
      entityId: row.id,
      summary: String(payload.title ?? 'New workspace notification'),
    });
    return;
  }

  if (row.job_type === 'reminder.overdue' && row.organization_id) {
    const today = new Date().toISOString().slice(0, 10);
    const overdueTasks = db
      .prepare(
        `SELECT t.id, t.title, t.due_date, t.assignee_id, u.email AS assignee_email
         FROM tasks t
         LEFT JOIN users u ON u.id = t.assignee_id
         WHERE t.organization_id = ? AND t.status <> 'done' AND t.due_date < ?`,
      )
      .all(row.organization_id, today) as {
      id: string;
      title: string;
      due_date: string;
      assignee_id: string | null;
      assignee_email: string | null;
    }[];

    for (const task of overdueTasks) {
      if (task.assignee_id) {
        db.prepare(
          `INSERT INTO notifications (id, organization_id, user_id, title, message, event_type, resource_type, resource_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          `ntf-${crypto.randomUUID().slice(0, 8)}`,
          row.organization_id,
          task.assignee_id,
          'Overdue task reminder',
          `"${task.title}" was due on ${task.due_date}.`,
          'reminder.overdue',
          'task',
          task.id,
          now,
        );
      }
      if (task.assignee_email) {
        db.prepare(
          `INSERT INTO outbound_emails (id, organization_id, recipient_email, subject, body_preview, provider, provider_message_id, status, created_at, sent_at)
           VALUES (?, ?, ?, ?, ?, 'resend-sandbox', ?, 'sent', ?, ?)`,
        ).run(
          `eml-${crypto.randomUUID().slice(0, 8)}`,
          row.organization_id,
          task.assignee_email,
          `Reminder: ${task.title} overdue`,
          `Task "${task.title}" is past due date ${task.due_date}. Processed by ${workerId}.`,
          `msg_${crypto.randomUUID().slice(0, 12)}`,
          now,
          now,
        );
      }
    }
    emitOrgRealtimeEvent({
      organizationId: row.organization_id,
      eventType: 'reminder.sweep.completed',
      entityType: 'job',
      entityId: row.id,
      summary: `Overdue sweep scanned ${overdueTasks.length} overdue tasks`,
    });
    return;
  }

  if (row.job_type === 'email.send') {
    db.prepare(
      `INSERT INTO outbound_emails (id, organization_id, recipient_email, subject, body_preview, provider, provider_message_id, status, created_at, sent_at)
       VALUES (?, ?, ?, ?, ?, 'resend-sandbox', ?, 'sent', ?, ?)`,
    ).run(
      `eml-${crypto.randomUUID().slice(0, 8)}`,
      row.organization_id,
      String(payload.recipientEmail ?? 'team@worksphere.io'),
      String(payload.subject ?? 'WorkSphere Notification'),
      String(payload.message ?? '').slice(0, 300),
      `msg_${crypto.randomUUID().slice(0, 12)}`,
      now,
      now,
    );
    return;
  }

  if (row.job_type === 'analytics.snapshot' && row.organization_id) {
    emitOrgRealtimeEvent({
      organizationId: row.organization_id,
      eventType: 'analytics.snapshot.ready',
      entityType: 'job',
      entityId: row.id,
      summary: 'Background analytics snapshot completed',
    });
  }
}

export function processQueueBatch(
  db: SqliteDb,
  options: {
    workerId?: string;
    organizationId?: string | null;
    limit?: number;
    nowIso?: string;
  } = {},
): {
  processed: number;
  completed: number;
  retried: number;
  deadLettered: number;
  jobs: BackgroundJobDto[];
} {
  const workerId = options.workerId ?? `worker-${crypto.randomUUID().slice(0, 6)}`;
  const limit = Math.min(50, Math.max(1, options.limit ?? 10));
  const nowIso = options.nowIso ?? new Date().toISOString();
  const nowMs = new Date(nowIso).getTime();

  let completed = 0;
  let retried = 0;
  let deadLettered = 0;
  const touched: BackgroundJobDto[] = [];

  for (let i = 0; i < limit; i++) {
    const candidate = (
      options.organizationId
        ? db
            .prepare(
              `SELECT * FROM background_jobs
               WHERE organization_id = ? AND status = 'pending' AND available_at <= ?
               ORDER BY available_at ASC, created_at ASC
               LIMIT 1`,
            )
            .get(options.organizationId, nowIso)
        : db
            .prepare(
              `SELECT * FROM background_jobs
               WHERE status = 'pending' AND available_at <= ?
               ORDER BY available_at ASC, created_at ASC
               LIMIT 1`,
            )
            .get(nowIso)
    ) as JobRow | undefined;

    if (!candidate) {
      break;
    }

    const leased = withTransaction(db, () => {
      const claim = db
        .prepare(
          `UPDATE background_jobs
           SET status = 'processing', locked_by = ?, locked_at = ?, updated_at = ?
           WHERE id = ? AND status = 'pending' AND available_at <= ?`,
        )
        .run(workerId, nowIso, nowIso, candidate.id, nowIso);
      return Number(claim.changes) === 1;
    });

    if (!leased) {
      continue;
    }

    try {
      executeJobHandler(db, candidate, workerId);
      const doneAt = new Date().toISOString();
      db.prepare(
        `UPDATE background_jobs
         SET status = 'completed',
             attempts = attempts + 1,
             locked_by = NULL,
             locked_at = NULL,
             last_error = NULL,
             completed_at = ?,
             updated_at = ?
         WHERE id = ?`,
      ).run(doneAt, doneAt, candidate.id);
      completed++;
    } catch (err) {
      const nextAttempts = candidate.attempts + 1;
      const errMessage = err instanceof Error ? err.message : 'Job execution failed';
      const ts = new Date().toISOString();

      if (nextAttempts >= candidate.max_attempts) {
        db.prepare(
          `UPDATE background_jobs
           SET status = 'dead_letter',
               attempts = ?,
               locked_by = NULL,
               locked_at = NULL,
               last_error = ?,
               updated_at = ?
           WHERE id = ?`,
        ).run(nextAttempts, errMessage, ts, candidate.id);
        deadLettered++;
      } else {
        const backoffMs = Math.pow(2, nextAttempts - 1) * 5_000;
        const nextAvailable = new Date(nowMs + backoffMs).toISOString();
        db.prepare(
          `UPDATE background_jobs
           SET status = 'pending',
               attempts = ?,
               available_at = ?,
               locked_by = NULL,
               locked_at = NULL,
               last_error = ?,
               updated_at = ?
           WHERE id = ?`,
        ).run(nextAttempts, nextAvailable, errMessage, ts, candidate.id);
        retried++;
      }
    }

    const updated = db
      .prepare('SELECT * FROM background_jobs WHERE id = ?')
      .get(candidate.id) as unknown as JobRow;
    touched.push(toJobDto(updated));
  }

  return {
    processed: touched.length,
    completed,
    retried,
    deadLettered,
    jobs: touched,
  };
}

export function listOrganizationJobs(
  db: SqliteDb,
  organizationId: string,
  status?: string,
): BackgroundJobDto[] {
  const rows = (
    status
      ? db
          .prepare(
            `SELECT * FROM background_jobs
             WHERE organization_id = ? AND status = ?
             ORDER BY created_at DESC LIMIT 50`,
          )
          .all(organizationId, status)
      : db
          .prepare(
            `SELECT * FROM background_jobs
             WHERE organization_id = ?
             ORDER BY created_at DESC LIMIT 50`,
          )
          .all(organizationId)
  ) as unknown as JobRow[];
  return rows.map(toJobDto);
}

export function retryDeadLetterJob(
  db: SqliteDb,
  actor: { userId: string; email: string; organizationId: string },
  jobId: string,
  requestId: string,
): BackgroundJobDto {
  const row = db
    .prepare('SELECT * FROM background_jobs WHERE id = ?')
    .get(jobId) as unknown as JobRow | undefined;

  if (!row) {
    throw notFound('Background job not found', 'JOB_NOT_FOUND');
  }
  if (row.organization_id !== actor.organizationId) {
    throw forbidden('You cannot retry jobs belonging to another organization', 'TENANT_FORBIDDEN');
  }
  if (row.status !== 'dead_letter') {
    throw conflict('Only dead-letter jobs can be re-queued for retry', 'JOB_NOT_DEAD_LETTER');
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE background_jobs
     SET status = 'pending',
         attempts = 0,
         available_at = ?,
         locked_by = NULL,
         locked_at = NULL,
         last_error = NULL,
         updated_at = ?
     WHERE id = ?`,
  ).run(now, now, jobId);

  recordAuditLog(db, {
    organizationId: actor.organizationId,
    actorId: actor.userId,
    actorEmail: actor.email,
    action: 'JOB_RETRY_QUEUED',
    resourceType: 'background_job',
    resourceId: jobId,
    requestId,
  });

  const refreshed = db.prepare('SELECT * FROM background_jobs WHERE id = ?').get(jobId) as unknown as JobRow;
  return toJobDto(refreshed);
}

export function listUserNotifications(
  db: SqliteDb,
  userId: string,
  organizationId: string,
): NotificationDto[] {
  const rows = db
    .prepare(
      `SELECT id, organization_id, user_id, title, message, event_type, resource_type, resource_id, read_at, created_at
       FROM notifications
       WHERE user_id = ? AND organization_id = ?
       ORDER BY created_at DESC LIMIT 30`,
    )
    .all(userId, organizationId) as {
    id: string;
    organization_id: string;
    user_id: string;
    title: string;
    message: string;
    event_type: string;
    resource_type: string;
    resource_id: string;
    read_at: string | null;
    created_at: string;
  }[];

  return rows.map((r) => ({
    id: r.id,
    organizationId: r.organization_id,
    userId: r.user_id,
    title: r.title,
    message: r.message,
    eventType: r.event_type,
    resourceType: r.resource_type,
    resourceId: r.resource_id,
    readAt: r.read_at,
    createdAt: r.created_at,
  }));
}

export function markNotificationRead(
  db: SqliteDb,
  userId: string,
  organizationId: string,
  notificationId: string,
): NotificationDto {
  const row = db
    .prepare('SELECT * FROM notifications WHERE id = ?')
    .get(notificationId) as
    | {
        id: string;
        organization_id: string;
        user_id: string;
        title: string;
        message: string;
        event_type: string;
        resource_type: string;
        resource_id: string;
        read_at: string | null;
        created_at: string;
      }
    | undefined;

  if (!row) {
    throw notFound('Notification not found', 'NOTIFICATION_NOT_FOUND');
  }
  if (row.organization_id !== organizationId || row.user_id !== userId) {
    throw forbidden('Cannot access another user notification', 'NOTIFICATION_FORBIDDEN');
  }

  const now = row.read_at ?? new Date().toISOString();
  db.prepare('UPDATE notifications SET read_at = ? WHERE id = ?').run(now, notificationId);

  return {
    id: row.id,
    organizationId: row.organization_id,
    userId: row.user_id,
    title: row.title,
    message: row.message,
    eventType: row.event_type,
    resourceType: row.resource_type,
    resourceId: row.resource_id,
    readAt: now,
    createdAt: row.created_at,
  };
}
