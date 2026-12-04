import { Router } from 'express';
import {
  createOrganizationSchema,
  updateOrganizationStatusSchema,
} from '@worksphere/shared';
import type { AppConfig } from '../../config/env';
import { createPlatformController } from '../../controllers/platformController';
import type { SqliteDb } from '../../db/sqlite';
import { createAuthMiddleware, requireRole } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';

export function createPlatformRouter(config: AppConfig, db: SqliteDb): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config, db);
  const controller = createPlatformController(db);

  router.use(requireAuth, requireRole('platform_admin'));

  router.get('/summary', controller.getSummary);
  router.get('/organizations', controller.listOrganizations);
  router.post(
    '/organizations',
    validateBody(createOrganizationSchema),
    controller.createOrganization,
  );
  router.patch(
    '/organizations/:orgId/status',
    validateBody(updateOrganizationStatusSchema),
    controller.updateOrganizationStatus,
  );
  router.get('/audit-logs', controller.listAuditLogs);

  return router;
}
