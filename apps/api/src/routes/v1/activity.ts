import { Router } from 'express';
import type { AppConfig } from '../../config/env';
import { createActivityController } from '../../controllers/activityController';
import type { SqliteDb } from '../../db/sqlite';
import {
  createAuthMiddleware,
  requirePermission,
  requireTenantContext,
} from '../../middleware/auth';

export function createActivityRouter(config: AppConfig, db: SqliteDb): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config, db);
  const controller = createActivityController(db);

  router.use(requireAuth, requireTenantContext);
  router.get('/', requirePermission('org:activity:read'), controller.list);

  return router;
}
