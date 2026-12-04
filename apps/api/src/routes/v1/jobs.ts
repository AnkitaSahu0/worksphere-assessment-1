import { Router } from 'express';
import { enqueueJobSchema } from '@worksphere/shared';
import type { AppConfig } from '../../config/env';
import type { SqliteDb } from '../../db/sqlite';
import {
  createAuthMiddleware,
  requirePermission,
  requireTenantContext,
} from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import {
  enqueueBackgroundJob,
  listOrganizationJobs,
  listUserNotifications,
  markNotificationRead,
  processQueueBatch,
  recoverStaleProcessingJobs,
  retryDeadLetterJob,
} from '../../services/queueService';
import { attachSseStream } from '../../services/realtimeService';
import { sendOk } from '../../utils/response';

export function createRealtimeRouter(config: AppConfig, db: SqliteDb): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config, db);

  router.get('/stream', requireAuth, requireTenantContext, (req, res) => {
    attachSseStream(req, res, req.auth!.organizationId!);
  });

  return router;
}

export function createJobsRouter(config: AppConfig, db: SqliteDb): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config, db);

  router.use(requireAuth, requireTenantContext);

  router.get('/notifications', requirePermission('org:jobs:read'), (req, res) => {
    const notifications = listUserNotifications(
      db,
      req.auth!.userId,
      req.auth!.organizationId!,
    );
    sendOk(res, notifications);
  });

  router.post(
    '/notifications/:notificationId/read',
    requirePermission('org:jobs:read'),
    (req, res) => {
      const updated = markNotificationRead(
        db,
        req.auth!.userId,
        req.auth!.organizationId!,
        String(req.params.notificationId),
      );
      sendOk(res, updated);
    },
  );

  router.get('/', requirePermission('org:jobs:read'), (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const jobs = listOrganizationJobs(db, req.auth!.organizationId!, status);
    sendOk(res, jobs);
  });

  router.post(
    '/',
    requirePermission('org:jobs:write'),
    validateBody(enqueueJobSchema),
    (req, res) => {
      const payload = {
        ...(req.body.payload ?? {}),
        ...(req.body.simulateFailure ? { simulateFailure: true } : {}),
      };
      const result = enqueueBackgroundJob(db, {
        organizationId: req.auth!.organizationId!,
        jobType: req.body.jobType,
        payload,
        idempotencyKey: req.body.idempotencyKey,
        maxAttempts: req.body.maxAttempts,
      });
      sendOk(res, result, result.deduplicated ? 200 : 201);
    },
  );

  router.post('/process', requirePermission('org:jobs:write'), (req, res) => {
    const summary = processQueueBatch(db, {
      organizationId: req.auth!.organizationId!,
      limit: 20,
    });
    sendOk(res, summary);
  });

  router.post('/recover', requirePermission('org:jobs:write'), (req, res) => {
    const staleBeforeIso =
      typeof req.body?.staleBeforeIso === 'string' ? req.body.staleBeforeIso : undefined;
    const summary = recoverStaleProcessingJobs(db, staleBeforeIso);
    sendOk(res, summary);
  });

  router.post('/:jobId/retry', requirePermission('org:jobs:write'), (req, res) => {
    const job = retryDeadLetterJob(
      db,
      {
        userId: req.auth!.userId,
        email: req.auth!.email,
        organizationId: req.auth!.organizationId!,
      },
      String(req.params.jobId),
      req.requestId,
    );
    sendOk(res, job);
  });

  return router;
}
