import { Router } from 'express';
import type { AppConfig } from '../../config/env';
import { createCommentsController } from '../../controllers/commentsController';
import type { SqliteDb } from '../../db/sqlite';
import {
  createAuthMiddleware,
  requirePermission,
  requireTenantContext,
} from '../../middleware/auth';

export function createCommentsRouter(config: AppConfig, db: SqliteDb): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config, db);
  const controller = createCommentsController(db);

  router.use(requireAuth, requireTenantContext);

  router.delete(
    '/:commentId',
    requirePermission('org:comments:write'),
    controller.remove,
  );

  return router;
}
