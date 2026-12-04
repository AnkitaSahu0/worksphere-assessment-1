import type { NextFunction, Request, Response } from 'express';
import type { SqliteDb } from '../db/sqlite';
import { listAuditLogs } from '../services/auditService';
import {
  createOrganizationWithOwner,
  listOrganizations,
  updateOrganizationStatus,
} from '../services/orgService';
import { sendOk } from '../utils/response';

export function createPlatformController(db: SqliteDb) {
  return {
    getSummary(_req: Request, res: Response): void {
      const orgs = listOrganizations(db);
      const totalUsers = (
        db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number }
      ).count;
      const totalProjects = (
        db.prepare('SELECT COUNT(*) AS count FROM projects').get() as { count: number }
      ).count;
      const totalTasks = (
        db.prepare('SELECT COUNT(*) AS count FROM tasks').get() as { count: number }
      ).count;

      sendOk(res, {
        organizationsCount: orgs.length,
        activeOrganizationsCount: orgs.filter((o) => o.status === 'active').length,
        suspendedOrganizationsCount: orgs.filter((o) => o.status === 'suspended').length,
        totalUsers,
        totalProjects,
        totalTasks,
      });
    },

    listOrganizations(_req: Request, res: Response): void {
      const orgs = listOrganizations(db);
      sendOk(res, orgs, 200, { total: orgs.length });
    },

    createOrganization(req: Request, res: Response, next: NextFunction): void {
      try {
        const org = createOrganizationWithOwner(
          db,
          req.body,
          { userId: req.auth!.userId, email: req.auth!.email },
          req.requestId,
        );
        sendOk(res, org, 201);
      } catch (err) {
        next(err);
      }
    },

    updateOrganizationStatus(req: Request, res: Response, next: NextFunction): void {
      try {
        const updated = updateOrganizationStatus(
          db,
          String(req.params.orgId),
          req.body,
          { userId: req.auth!.userId, email: req.auth!.email },
          req.requestId,
        );
        sendOk(res, updated);
      } catch (err) {
        next(err);
      }
    },

    listAuditLogs(req: Request, res: Response): void {
      const page = Number(req.query.page ?? 1);
      const pageSize = Number(req.query.pageSize ?? 20);
      const action = typeof req.query.action === 'string' ? req.query.action : undefined;

      const result = listAuditLogs(db, { page, pageSize, action });
      sendOk(res, result.items, 200, {
        page: result.page,
        pageSize: result.pageSize,
        total: result.total,
      });
    },
  };
}
