import crypto from 'node:crypto';
import { Router } from 'express';
import {
  checkoutSubscriptionSchema,
  presignStorageSchema,
  registerWebhookSchema,
  sendEmailSchema,
} from '@worksphere/shared';
import type { AppConfig } from '../../config/env';
import type { SqliteDb } from '../../db/sqlite';
import {
  createAuthMiddleware,
  requirePermission,
  requireTenantContext,
} from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import {
  createPresignedStorageUpload,
  deleteWebhookEndpoint,
  dispatchOutboundEmail,
  generateOrganizationCalendarIcs,
  getIntegrationsOverview,
  processSignedBillingWebhook,
  registerWebhookEndpoint,
  signWebhookHeader,
} from '../../services/integrationsService';
import { sendOk } from '../../utils/response';

export function createIntegrationsRouter(config: AppConfig, db: SqliteDb): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config, db);

  // Inbound signed payment/subscription webhook endpoint (verified by HMAC signature, idempotent via webhook_events)
  router.post('/webhooks/billing', (req, res, next) => {
    try {
      const rawBody =
        typeof (req as { rawBody?: string }).rawBody === 'string'
          ? (req as { rawBody?: string }).rawBody!
          : JSON.stringify(req.body ?? {});
      const sigHeader = req.header('x-worksphere-signature') ?? undefined;
      const result = processSignedBillingWebhook(
        db,
        config,
        rawBody,
        sigHeader,
        req.requestId,
      );
      sendOk(res, result);
    } catch (err) {
      next(err);
    }
  });

  router.use(requireAuth, requireTenantContext);

  router.get('/overview', requirePermission('org:integrations:read'), (req, res) => {
    const overview = getIntegrationsOverview(db, req.auth!.organizationId!);
    sendOk(res, overview);
  });

  router.get('/calendar.ics', requirePermission('org:projects:read'), (req, res) => {
    const ics = generateOrganizationCalendarIcs(db, req.auth!.organizationId!);
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="worksphere-schedule.ics"');
    res.status(200).send(ics);
  });

  router.post(
    '/emails',
    requirePermission('org:integrations:write'),
    validateBody(sendEmailSchema),
    (req, res) => {
      const email = dispatchOutboundEmail(
        db,
        {
          userId: req.auth!.userId,
          email: req.auth!.email,
          organizationId: req.auth!.organizationId!,
        },
        req.body,
        req.requestId,
      );
      sendOk(res, email, 201);
    },
  );

  router.post(
    '/storage/presign',
    requirePermission('org:attachments:write'),
    validateBody(presignStorageSchema),
    (req, res) => {
      const presigned = createPresignedStorageUpload(
        db,
        config,
        req.auth!.organizationId!,
        req.body,
      );
      sendOk(res, presigned, 201);
    },
  );

  router.post(
    '/webhooks',
    requirePermission('org:integrations:write'),
    validateBody(registerWebhookSchema),
    (req, res) => {
      const created = registerWebhookEndpoint(
        db,
        {
          userId: req.auth!.userId,
          email: req.auth!.email,
          organizationId: req.auth!.organizationId!,
        },
        req.body,
        req.requestId,
      );
      sendOk(res, created, 201);
    },
  );

  router.delete(
    '/webhooks/:endpointId',
    requirePermission('org:integrations:write'),
    (req, res) => {
      deleteWebhookEndpoint(
        db,
        {
          userId: req.auth!.userId,
          email: req.auth!.email,
          organizationId: req.auth!.organizationId!,
        },
        String(req.params.endpointId),
        req.requestId,
      );
      sendOk(res, { deleted: true });
    },
  );

  // Sandbox billing checkout: initiates subscription update and processes a signed webhook event idempotently.
  router.post(
    '/billing/checkout',
    requirePermission('org:integrations:write'),
    validateBody(checkoutSubscriptionSchema),
    (req, res) => {
      const eventId = `evt_sbx_${crypto.randomUUID().slice(0, 12)}`;
      const eventPayload = JSON.stringify({
        id: eventId,
        provider: 'stripe-sandbox',
        type: 'checkout.completed',
        data: {
          organizationId: req.auth!.organizationId!,
          plan: req.body.plan,
          status: 'active',
        },
      });
      const sigHeader = signWebhookHeader(eventPayload, config.webhookSigningSecret);
      const result = processSignedBillingWebhook(
        db,
        config,
        eventPayload,
        sigHeader,
        req.requestId,
      );
      sendOk(res, {
        checkoutSessionId: `cs_sbx_${crypto.randomUUID().slice(0, 10)}`,
        webhookEventId: eventId,
        ...result,
      });
    },
  );

  return router;
}
