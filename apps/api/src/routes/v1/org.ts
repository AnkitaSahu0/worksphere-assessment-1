import { Router } from 'express';
import { createInvitationSchema, updateMemberRoleSchema } from '@worksphere/shared';
import type { AppConfig } from '../../config/env';
import { createOrgController } from '../../controllers/orgController';
import type { SqliteDb } from '../../db/sqlite';
import {
  createAuthMiddleware,
  requirePermission,
  requireTenantContext,
} from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';

export function createOrgRouter(config: AppConfig, db: SqliteDb): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config, db);
  const controller = createOrgController(db);

  router.use(requireAuth, requireTenantContext);

  router.get('/members', requirePermission('org:members:read'), controller.listMembers);
  router.patch(
    '/members/:memberId/role',
    requirePermission('org:members:write'),
    validateBody(updateMemberRoleSchema),
    controller.updateMemberRole,
  );

  router.get('/invitations', requirePermission('org:invitations:read'), controller.listInvitations);
  router.post(
    '/invitations',
    requirePermission('org:invitations:write'),
    validateBody(createInvitationSchema),
    controller.createInvitation,
  );
  router.delete(
    '/invitations/:invitationId',
    requirePermission('org:invitations:write'),
    controller.revokeInvitation,
  );

  router.get('/audit-logs', requirePermission('org:audit:read'), controller.listAuditLogs);

  return router;
}
