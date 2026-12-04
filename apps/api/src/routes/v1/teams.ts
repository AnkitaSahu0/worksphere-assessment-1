import { Router } from 'express';
import { addTeamMemberSchema, createTeamSchema } from '@worksphere/shared';
import type { AppConfig } from '../../config/env';
import { createTeamsController } from '../../controllers/teamsController';
import type { SqliteDb } from '../../db/sqlite';
import {
  createAuthMiddleware,
  requirePermission,
  requireTenantContext,
} from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';

export function createTeamsRouter(config: AppConfig, db: SqliteDb): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config, db);
  const controller = createTeamsController(db);

  router.use(requireAuth, requireTenantContext);

  router.get('/', requirePermission('org:teams:read'), controller.list);
  router.get('/:teamId', requirePermission('org:teams:read'), controller.getById);
  router.post(
    '/',
    requirePermission('org:teams:write'),
    validateBody(createTeamSchema),
    controller.create,
  );
  router.post(
    '/:teamId/members',
    requirePermission('org:teams:write'),
    validateBody(addTeamMemberSchema),
    controller.addMember,
  );
  router.delete(
    '/:teamId/members/:userId',
    requirePermission('org:teams:write'),
    controller.removeMember,
  );
  router.delete('/:teamId', requirePermission('org:teams:write'), controller.remove);

  return router;
}
