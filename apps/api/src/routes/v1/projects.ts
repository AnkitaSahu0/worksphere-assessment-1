import { Router } from 'express';
import {
  createMilestoneSchema,
  createProjectSchema,
  updateProjectSchema,
} from '@worksphere/shared';
import type { AppConfig } from '../../config/env';
import { createMilestonesController } from '../../controllers/milestonesController';
import { createProjectsController } from '../../controllers/projectsController';
import type { SqliteDb } from '../../db/sqlite';
import {
  createAuthMiddleware,
  requirePermission,
  requireTenantContext,
} from '../../middleware/auth';
import { createIdempotencyMiddleware } from '../../middleware/idempotency';
import { validateBody } from '../../middleware/validate';

export function createProjectsRouter(config: AppConfig, db: SqliteDb): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config, db);
  const idempotency = createIdempotencyMiddleware(db);
  const projectsController = createProjectsController(db);
  const milestonesController = createMilestonesController(db);

  router.use(requireAuth, requireTenantContext);

  router.get('/', requirePermission('org:projects:read'), projectsController.list);
  router.get('/:projectId', requirePermission('org:projects:read'), projectsController.getById);
  router.post(
    '/',
    requirePermission('org:projects:write'),
    idempotency,
    validateBody(createProjectSchema),
    projectsController.create,
  );
  router.patch(
    '/:projectId',
    requirePermission('org:projects:write'),
    validateBody(updateProjectSchema),
    projectsController.update,
  );

  // Project-scoped Milestones
  router.get(
    '/:projectId/milestones',
    requirePermission('org:milestones:read'),
    milestonesController.listByProject,
  );
  router.post(
    '/:projectId/milestones',
    requirePermission('org:milestones:write'),
    validateBody(createMilestoneSchema),
    milestonesController.createForProject,
  );

  return router;
}
