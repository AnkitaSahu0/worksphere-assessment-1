import crypto from 'node:crypto';
import type {
  OrganizationPlan,
  OutboundEmailDto,
  PresignStorageInput,
  RegisterWebhookInput,
  SendEmailInput,
  SubscriptionDto,
  WebhookEndpointDto,
  WebhookEventDto,
} from '@worksphere/shared';
import type { AppConfig } from '../config/env';
import type { SqliteDb } from '../db/sqlite';
import { withTransaction } from '../db/sqlite';
import { forbidden, notFound, unauthorized } from '../utils/errors';
import { recordAuditLog } from './auditService';
import { enqueueBackgroundJob, processQueueBatch } from './queueService';
import { emitOrgRealtimeEvent } from './realtimeService';

export function signWebhookHeader(
  rawBody: string,
  secret: string,
  timestampSec = Math.floor(Date.now() / 1000),
): string {
  const signedPayload = `${timestampSec}.${rawBody}`;
  const sig = crypto.createHmac('sha256', secret).update(signedPayload).digest('hex');
  return `t=${timestampSec},v1=${sig}`;
}

export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | undefined,
  secret: string,
  maxAgeSeconds = 300,
): void {
  if (!signatureHeader) {
    throw unauthorized('Missing webhook signature header', 'MISSING_WEBHOOK_SIGNATURE');
  }

  const parts = Object.fromEntries(
    signatureHeader
      .split(',')
      .map((pair) => pair.trim().split('='))
      .filter(([k, v]) => k && v),
  ) as { t?: string; v1?: string };

  const timestampSec = Number(parts.t);
  if (!parts.t || !Number.isFinite(timestampSec) || !parts.v1) {
    throw unauthorized('Malformed webhook signature header', 'INVALID_WEBHOOK_SIGNATURE');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - timestampSec) > maxAgeSeconds) {
    throw unauthorized('Webhook timestamp outside tolerance window', 'WEBHOOK_TIMESTAMP_EXPIRED');
  }

  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(`${parts.t}.${rawBody}`)
    .digest('hex');

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const providedBuf = Buffer.from(parts.v1, 'hex');

  if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
    throw unauthorized('Invalid webhook signature', 'INVALID_WEBHOOK_SIGNATURE');
  }
}

export function dispatchOutboundEmail(
  db: SqliteDb,
  actor: { userId: string; email: string; organizationId: string },
  input: SendEmailInput,
  requestId: string,
): OutboundEmailDto {
  const now = new Date().toISOString();
  const id = `eml-${crypto.randomUUID().slice(0, 8)}`;
  const providerMessageId = `msg_${crypto.randomUUID().slice(0, 12)}`;

  db.prepare(
    `INSERT INTO outbound_emails (id, organization_id, recipient_email, subject, body_preview, provider, provider_message_id, status, created_at, sent_at)
     VALUES (?, ?, ?, ?, ?, 'resend-sandbox', ?, 'sent', ?, ?)`,
  ).run(
    id,
    actor.organizationId,
    input.recipientEmail.trim().toLowerCase(),
    input.subject.trim(),
    input.message.trim().slice(0, 300),
    providerMessageId,
    now,
    now,
  );

  recordAuditLog(db, {
    organizationId: actor.organizationId,
    actorId: actor.userId,
    actorEmail: actor.email,
    action: 'OUTBOUND_EMAIL_SENT',
    resourceType: 'email',
    resourceId: id,
    metadata: { provider: 'resend-sandbox', recipientEmail: input.recipientEmail.trim().toLowerCase() },
    requestId,
  });

  const row = db.prepare('SELECT * FROM outbound_emails WHERE id = ?').get(id) as {
    id: string;
    organization_id: string | null;
    recipient_email: string;
    subject: string;
    body_preview: string;
    provider: string;
    provider_message_id: string | null;
    status: 'queued' | 'sent' | 'failed';
    created_at: string;
    sent_at: string | null;
  };

  return {
    id: row.id,
    organizationId: row.organization_id,
    recipientEmail: row.recipient_email,
    subject: row.subject,
    bodyPreview: row.body_preview,
    provider: row.provider,
    providerMessageId: row.provider_message_id,
    status: row.status,
    createdAt: row.created_at,
    sentAt: row.sent_at,
  };
}

export function createPresignedStorageUpload(
  db: SqliteDb,
  config: AppConfig,
  organizationId: string,
  input: PresignStorageInput,
): {
  storageKey: string;
  uploadUrl: string;
  downloadUrl: string;
  expiresAt: string;
  provider: string;
} {
  const task = db
    .prepare('SELECT id, organization_id FROM tasks WHERE id = ?')
    .get(input.taskId) as { id: string; organization_id: string } | undefined;

  if (!task) {
    throw notFound('Target task not found', 'TASK_NOT_FOUND');
  }
  if (task.organization_id !== organizationId) {
    throw forbidden('Cannot presign object storage for another organization', 'TENANT_FORBIDDEN');
  }

  const safeName = input.fileName.replace(/\s+/g, '-').toLowerCase();
  const storageKey = `${organizationId}/${task.id}/${crypto.randomUUID().slice(0, 8)}-${safeName}`;
  const expEpoch = Math.floor(Date.now() / 1000) + 900;
  const sig = crypto
    .createHmac('sha256', config.storageSigningSecret)
    .update(`${storageKey}:${input.mimeType}:${expEpoch}`)
    .digest('hex');

  return {
    provider: 's3-compatible-presigner',
    storageKey,
    uploadUrl: `https://storage.worksphere.local/upload/${encodeURIComponent(storageKey)}?exp=${expEpoch}&sig=${sig}`,
    downloadUrl: `https://storage.worksphere.local/objects/${encodeURIComponent(storageKey)}?exp=${expEpoch}&sig=${sig}`,
    expiresAt: new Date(expEpoch * 1000).toISOString(),
  };
}

export function generateOrganizationCalendarIcs(db: SqliteDb, organizationId: string): string {
  const org = db
    .prepare('SELECT name, slug FROM organizations WHERE id = ?')
    .get(organizationId) as { name: string; slug: string } | undefined;

  const tasks = db
    .prepare(
      `SELECT t.id, t.title, t.status, t.priority, t.due_date, p.project_key
       FROM tasks t
       JOIN projects p ON p.id = t.project_id
       WHERE t.organization_id = ?
       ORDER BY t.due_date ASC`,
    )
    .all(organizationId) as {
    id: string;
    title: string;
    status: string;
    priority: string;
    due_date: string;
    project_key: string;
  }[];

  const milestones = db
    .prepare(
      `SELECT m.id, m.title, m.status, m.due_date, p.project_key
       FROM milestones m
       JOIN projects p ON p.id = m.project_id
       WHERE m.organization_id = ?
       ORDER BY m.due_date ASC`,
    )
    .all(organizationId) as {
    id: string;
    title: string;
    status: string;
    due_date: string;
    project_key: string;
  }[];

  const escapeIcs = (value: string) =>
    value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');

  const dtStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//WorkSphere//Schedule Feed//EN',
    `X-WR-CALNAME:${escapeIcs(org?.name ?? 'WorkSphere')} Schedule`,
  ];

  for (const t of tasks) {
    const dt = t.due_date.replace(/-/g, '');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${t.id}@worksphere.local`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;VALUE=DATE:${dt}`,
      `SUMMARY:[${escapeIcs(t.project_key)}] ${escapeIcs(t.title)}`,
      `DESCRIPTION:Task (${escapeIcs(t.priority)} / ${escapeIcs(t.status)})`,
      'END:VEVENT',
    );
  }

  for (const m of milestones) {
    const dt = m.due_date.replace(/-/g, '');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${m.id}@worksphere.local`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;VALUE=DATE:${dt}`,
      `SUMMARY:[Milestone · ${escapeIcs(m.project_key)}] ${escapeIcs(m.title)}`,
      `DESCRIPTION:Milestone status: ${escapeIcs(m.status)}`,
      'END:VEVENT',
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

export function registerWebhookEndpoint(
  db: SqliteDb,
  actor: { userId: string; email: string; organizationId: string },
  input: RegisterWebhookInput,
  requestId: string,
): { endpoint: WebhookEndpointDto; signingSecret: string } {
  const id = `whk-${crypto.randomUUID().slice(0, 8)}`;
  const rawSecret = `whsec_${crypto.randomBytes(24).toString('hex')}`;
  const secretHash = crypto.createHash('sha256').update(rawSecret).digest('hex');
  const secretLast4 = rawSecret.slice(-4);
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO webhook_endpoints (id, organization_id, target_url, event_types, secret_hash, secret_last4, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`,
  ).run(
    id,
    actor.organizationId,
    input.targetUrl.trim(),
    input.eventTypes.join(','),
    secretHash,
    secretLast4,
    now,
  );

  recordAuditLog(db, {
    organizationId: actor.organizationId,
    actorId: actor.userId,
    actorEmail: actor.email,
    action: 'WEBHOOK_ENDPOINT_REGISTERED',
    resourceType: 'webhook_endpoint',
    resourceId: id,
    metadata: { targetUrl: input.targetUrl.trim(), eventTypes: input.eventTypes },
    requestId,
  });

  return {
    endpoint: {
      id,
      organizationId: actor.organizationId,
      targetUrl: input.targetUrl.trim(),
      eventTypes: input.eventTypes,
      secretLast4,
      status: 'active',
      createdAt: now,
    },
    signingSecret: rawSecret,
  };
}

export function deleteWebhookEndpoint(
  db: SqliteDb,
  actor: { userId: string; email: string; organizationId: string },
  endpointId: string,
  requestId: string,
): void {
  const row = db
    .prepare('SELECT id, organization_id FROM webhook_endpoints WHERE id = ?')
    .get(endpointId) as { id: string; organization_id: string } | undefined;

  if (!row) {
    throw notFound('Webhook endpoint not found', 'WEBHOOK_NOT_FOUND');
  }
  if (row.organization_id !== actor.organizationId) {
    throw forbidden('Cannot delete another organization webhook endpoint', 'TENANT_FORBIDDEN');
  }

  db.prepare('DELETE FROM webhook_endpoints WHERE id = ?').run(endpointId);

  recordAuditLog(db, {
    organizationId: actor.organizationId,
    actorId: actor.userId,
    actorEmail: actor.email,
    action: 'WEBHOOK_ENDPOINT_DELETED',
    resourceType: 'webhook_endpoint',
    resourceId: endpointId,
    requestId,
  });
}

export function processSignedBillingWebhook(
  db: SqliteDb,
  config: AppConfig,
  rawBody: string,
  signatureHeader: string | undefined,
  requestId: string,
): {
  duplicate: boolean;
  provider: string;
  eventId: string;
  eventType: string;
  organizationId: string | null;
  plan?: OrganizationPlan;
} {
  verifyWebhookSignature(rawBody, signatureHeader, config.webhookSigningSecret);

  const event = JSON.parse(rawBody) as {
    id?: string;
    type?: string;
    provider?: string;
    data?: {
      organizationId?: string;
      plan?: OrganizationPlan;
      status?: 'active' | 'past_due' | 'canceled';
      customerId?: string;
      subscriptionId?: string;
    };
  };

  if (!event.id || !event.type || !event.data?.organizationId) {
    throw unauthorized('Invalid billing webhook payload structure', 'INVALID_WEBHOOK_PAYLOAD');
  }

  const eventId = event.id;
  const eventType = event.type;
  const provider = event.provider ?? 'stripe-sandbox';
  const organizationId = event.data.organizationId;

  const outcome = withTransaction(db, () => {
    const insertRes = db
      .prepare(
        `INSERT OR IGNORE INTO webhook_events (provider, event_id, organization_id, event_type, payload, status, received_at)
         VALUES (?, ?, ?, ?, ?, 'processed', ?)`,
      )
      .run(provider, eventId, organizationId, eventType, rawBody, new Date().toISOString());

    if (Number(insertRes.changes) === 0) {
      return { duplicate: true };
    }

    const plan = event.data?.plan;
    if (
      (eventType === 'subscription.updated' || eventType === 'checkout.completed') &&
      plan &&
      ['starter', 'growth', 'enterprise'].includes(plan)
    ) {
      const now = new Date().toISOString();
      const nextYear = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
      db.prepare('UPDATE organizations SET plan = ?, updated_at = ? WHERE id = ?').run(
        plan,
        now,
        organizationId,
      );
      db.prepare(
        `INSERT INTO subscriptions (organization_id, provider, provider_customer_id, provider_subscription_id, plan, status, current_period_end, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(organization_id) DO UPDATE SET
           plan = excluded.plan,
           status = excluded.status,
           provider_subscription_id = excluded.provider_subscription_id,
           current_period_end = excluded.current_period_end,
           updated_at = excluded.updated_at`,
      ).run(
        organizationId,
        provider,
        event.data?.customerId ?? `cus_${organizationId.slice(0, 8)}`,
        event.data?.subscriptionId ?? `sub_${crypto.randomUUID().slice(0, 10)}`,
        plan,
        event.data?.status ?? 'active',
        nextYear,
        now,
      );

      recordAuditLog(db, {
        organizationId,
        actorId: null,
        actorEmail: `webhook@${provider}`,
        action: 'SUBSCRIPTION_PLAN_UPDATED',
        resourceType: 'subscription',
        resourceId: organizationId,
        metadata: { eventId: event.id, plan },
        requestId,
      });

      enqueueBackgroundJob(db, {
        organizationId,
        jobType: 'notification.dispatch',
        idempotencyKey: `sub-upgrade:${eventId}`,
        payload: {
          title: 'Subscription plan updated',
          message: `Organization plan switched to ${plan.toUpperCase()} via verified ${provider} webhook.`,
          eventType: 'subscription.updated',
          resourceType: 'subscription',
          resourceId: organizationId,
        },
      });
    }

    return { duplicate: false };
  });

  if (!outcome.duplicate) {
    processQueueBatch(db, { organizationId, limit: 5 });
    emitOrgRealtimeEvent({
      organizationId,
      eventType: 'subscription.updated',
      entityType: 'subscription',
      entityId: organizationId,
      summary: `Subscription updated to ${event.data?.plan ?? 'active'} plan`,
    });
  }

  return {
    duplicate: outcome.duplicate,
    provider,
    eventId: event.id,
    eventType: event.type,
    organizationId,
    plan: event.data?.plan,
  };
}

export function getIntegrationsOverview(
  db: SqliteDb,
  organizationId: string,
): {
  subscription: SubscriptionDto | null;
  emails: OutboundEmailDto[];
  webhooks: WebhookEndpointDto[];
  webhookEvents: WebhookEventDto[];
} {
  const subRow = db
    .prepare('SELECT * FROM subscriptions WHERE organization_id = ?')
    .get(organizationId) as
    | {
        organization_id: string;
        provider: string;
        provider_customer_id: string;
        provider_subscription_id: string;
        plan: OrganizationPlan;
        status: 'active' | 'past_due' | 'canceled';
        current_period_end: string;
        updated_at: string;
      }
    | undefined;

  const emailRows = db
    .prepare('SELECT * FROM outbound_emails WHERE organization_id = ? ORDER BY created_at DESC LIMIT 20')
    .all(organizationId) as {
    id: string;
    organization_id: string | null;
    recipient_email: string;
    subject: string;
    body_preview: string;
    provider: string;
    provider_message_id: string | null;
    status: 'queued' | 'sent' | 'failed';
    created_at: string;
    sent_at: string | null;
  }[];

  const webhookRows = db
    .prepare('SELECT id, organization_id, target_url, event_types, secret_last4, status, created_at FROM webhook_endpoints WHERE organization_id = ? ORDER BY created_at DESC')
    .all(organizationId) as {
    id: string;
    organization_id: string;
    target_url: string;
    event_types: string;
    secret_last4: string;
    status: 'active' | 'disabled';
    created_at: string;
  }[];

  const eventRows = db
    .prepare('SELECT provider, event_id, organization_id, event_type, status, received_at FROM webhook_events WHERE organization_id = ? ORDER BY received_at DESC LIMIT 20')
    .all(organizationId) as {
    provider: string;
    event_id: string;
    organization_id: string | null;
    event_type: string;
    status: 'processed' | 'ignored';
    received_at: string;
  }[];

  return {
    subscription: subRow
      ? {
          organizationId: subRow.organization_id,
          provider: subRow.provider,
          providerCustomerId: subRow.provider_customer_id,
          providerSubscriptionId: subRow.provider_subscription_id,
          plan: subRow.plan,
          status: subRow.status,
          currentPeriodEnd: subRow.current_period_end,
          updatedAt: subRow.updated_at,
        }
      : null,
    emails: emailRows.map((e) => ({
      id: e.id,
      organizationId: e.organization_id,
      recipientEmail: e.recipient_email,
      subject: e.subject,
      bodyPreview: e.body_preview,
      provider: e.provider,
      providerMessageId: e.provider_message_id,
      status: e.status,
      createdAt: e.created_at,
      sentAt: e.sent_at,
    })),
    webhooks: webhookRows.map((w) => ({
      id: w.id,
      organizationId: w.organization_id,
      targetUrl: w.target_url,
      eventTypes: w.event_types.split(',').filter(Boolean),
      secretLast4: w.secret_last4,
      status: w.status,
      createdAt: w.created_at,
    })),
    webhookEvents: eventRows.map((ev) => ({
      provider: ev.provider,
      eventId: ev.event_id,
      organizationId: ev.organization_id,
      eventType: ev.event_type,
      status: ev.status,
      receivedAt: ev.received_at,
    })),
  };
}
