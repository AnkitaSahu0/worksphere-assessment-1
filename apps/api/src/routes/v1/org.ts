import { Router } from 'express';
import {
  createInvitationSchema,
  updateMemberRoleSchema,
} from '@worksphere/shared';
import type { AppConfig } from '../../config/env';
import type { SqliteDb } from '../../db/sqlite';
import {
  createAuthMiddleware,
  requirePermission,
  requireTenantContext,
} from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { listAuditLogs } from '../../services/auditService';
import {
  createInvitation,
  listInvitations,
  listOrganizationMembers,
  revokeInvitation,
  updateMemberRole,
} from '../../services/orgService';
import { sendOk } from '../../utils/response';

export function createOrgRouter(config: AppConfig, db: SqliteDb): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config, db);

  router.use(requireAuth, requireTenantContext);

  router.get('/members', requirePermission('org:members:read'), (req, res) => {
    const members = listOrganizationMembers(db, req.auth!.organizationId!);
    sendOk(res, members, 200, { total: members.length });
  });

  router.patch(
    '/members/:memberId/role',
    requirePermission('org:members:write'),
    validateBody(updateMemberRoleSchema),
    (req, res, next) => {
      try {
        const memberId = String(req.params.memberId);
        const updated = updateMemberRole(
          db,
          req.auth!.organizationId!,
          memberId,
          req.body.role,
          { userId: req.auth!.userId, email: req.auth!.email },
          req.requestId,
        );
        sendOk(res, updated);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/invitations', requirePermission('org:invitations:read'), (req, res) => {
    const invitations = listInvitations(db, req.auth!.organizationId!);
    sendOk(res, invitations, 200, { total: invitations.length });
  });

  router.post(
    '/invitations',
    requirePermission('org:invitations:write'),
    validateBody(createInvitationSchema),
    (req, res, next) => {
      try {
        const invitation = createInvitation(
          db,
          req.auth!.organizationId!,
          req.body,
          {
            userId: req.auth!.userId,
            email: req.auth!.email,
            fullName: req.auth!.fullName,
          },
          req.requestId,
        );
        sendOk(res, invitation, 201);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/invitations/:invitationId',
    requirePermission('org:invitations:write'),
    (req, res, next) => {
      try {
        const invitationId = String(req.params.invitationId);
        revokeInvitation(
          db,
          req.auth!.organizationId!,
          invitationId,
          { userId: req.auth!.userId, email: req.auth!.email },
          req.requestId,
        );
        sendOk(res, { revoked: true });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/audit-logs', requirePermission('org:audit:read'), (req, res) => {
    const page = Number(req.query.page ?? 1);
    const pageSize = Number(req.query.pageSize ?? 20);
    const action = typeof req.query.action === 'string' ? req.query.action : undefined;

    const result = listAuditLogs(db, {
      organizationId: req.auth!.organizationId!,
      page,
      pageSize,
      action,
    });
    sendOk(res, result.items, 200, {
      page: result.page,
      pageSize: result.pageSize,
      total: result.total,
    });
  });

  return router;
}
