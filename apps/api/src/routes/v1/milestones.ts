import { Router } from 'express';
import { updateMilestoneSchema } from '@worksphere/shared';
import type { AppConfig } from '../../config/env';
import { createMilestonesController } from '../../controllers/milestonesController';
import type { SqliteDb } from '../../db/sqlite';
import {
  createAuthMiddleware,
  requirePermission,
  requireTenantContext,
} from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';

export function createMilestonesRouter(config: AppConfig, db: SqliteDb): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config, db);
  const controller = createMilestonesController(db);

  router.use(requireAuth, requireTenantContext);

  router.get('/', requirePermission('org:milestones:read'), controller.listByOrg);
  router.patch(
    '/:milestoneId',
    requirePermission('org:milestones:write'),
    validateBody(updateMilestoneSchema),
    controller.update,
  );
  router.delete(
    '/:milestoneId',
    requirePermission('org:milestones:write'),
    controller.remove,
  );

  return router;
}
