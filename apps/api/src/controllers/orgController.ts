import type { NextFunction, Request, Response } from 'express';
import type { SqliteDb } from '../db/sqlite';
import { listAuditLogs } from '../services/auditService';
import {
  createInvitation,
  listInvitations,
  listOrganizationMembers,
  revokeInvitation,
  updateMemberRole,
} from '../services/orgService';
import { sendOk } from '../utils/response';

export function createOrgController(db: SqliteDb) {
  return {
    listMembers(req: Request, res: Response): void {
      const members = listOrganizationMembers(db, req.auth!.organizationId!);
      sendOk(res, members, 200, { total: members.length });
    },

    updateMemberRole(req: Request, res: Response, next: NextFunction): void {
      try {
        const updated = updateMemberRole(
          db,
          req.auth!.organizationId!,
          String(req.params.memberId),
          req.body.role,
          { userId: req.auth!.userId, email: req.auth!.email },
          req.requestId,
        );
        sendOk(res, updated);
      } catch (err) {
        next(err);
      }
    },

    listInvitations(req: Request, res: Response): void {
      const invitations = listInvitations(db, req.auth!.organizationId!);
      sendOk(res, invitations, 200, { total: invitations.length });
    },

    createInvitation(req: Request, res: Response, next: NextFunction): void {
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

    revokeInvitation(req: Request, res: Response, next: NextFunction): void {
      try {
        revokeInvitation(
          db,
          req.auth!.organizationId!,
          String(req.params.invitationId),
          { userId: req.auth!.userId, email: req.auth!.email },
          req.requestId,
        );
        sendOk(res, { revoked: true });
      } catch (err) {
        next(err);
      }
    },

    listAuditLogs(req: Request, res: Response): void {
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
    },
  };
}
