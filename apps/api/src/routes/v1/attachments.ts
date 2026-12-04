import { Router } from 'express';
import type { AppConfig } from '../../config/env';
import { createAttachmentsController } from '../../controllers/attachmentsController';
import type { SqliteDb } from '../../db/sqlite';
import {
  createAuthMiddleware,
  requirePermission,
  requireTenantContext,
} from '../../middleware/auth';

export function createAttachmentsRouter(config: AppConfig, db: SqliteDb): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config, db);
  const controller = createAttachmentsController(db);

  router.use(requireAuth, requireTenantContext);

  router.delete(
    '/:attachmentId',
    requirePermission('org:attachments:write'),
    controller.remove,
  );

  return router;
}
