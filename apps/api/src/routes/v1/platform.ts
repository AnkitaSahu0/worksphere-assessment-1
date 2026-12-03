import { Router } from 'express';
import {
  createOrganizationSchema,
  updateOrganizationStatusSchema,
} from '@worksphere/shared';
import type { AppConfig } from '../../config/env';
import type { SqliteDb } from '../../db/sqlite';
import { createAuthMiddleware, requireRole } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { listAuditLogs } from '../../services/auditService';
import {
  createOrganizationWithOwner,
  listOrganizations,
  updateOrganizationStatus,
} from '../../services/orgService';
import { sendOk } from '../../utils/response';

export function createPlatformRouter(config: AppConfig, db: SqliteDb): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config, db);

  router.use(requireAuth, requireRole('platform_admin'));

  router.get('/summary', (_req, res) => {
    const orgs = listOrganizations(db);
    const totalUsers = (db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number })
      .count;
    const totalProjects = (
      db.prepare('SELECT COUNT(*) AS count FROM projects').get() as { count: number }
    ).count;
    const totalTasks = (db.prepare('SELECT COUNT(*) AS count FROM tasks').get() as { count: number })
      .count;

    sendOk(res, {
      organizationsCount: orgs.length,
      activeOrganizationsCount: orgs.filter((o) => o.status === 'active').length,
      suspendedOrganizationsCount: orgs.filter((o) => o.status === 'suspended').length,
      totalUsers,
      totalProjects,
      totalTasks,
    });
  });

  router.get('/organizations', (_req, res) => {
    const orgs = listOrganizations(db);
    sendOk(res, orgs, 200, { total: orgs.length });
  });

  router.post(
    '/organizations',
    validateBody(createOrganizationSchema),
    (req, res, next) => {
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
  );

  router.patch(
    '/organizations/:orgId/status',
    validateBody(updateOrganizationStatusSchema),
    (req, res, next) => {
      try {
        const orgId = String(req.params.orgId);
        const updated = updateOrganizationStatus(
          db,
          orgId,
          req.body,
          { userId: req.auth!.userId, email: req.auth!.email },
          req.requestId,
        );
        sendOk(res, updated);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/audit-logs', (req, res) => {
    const page = Number(req.query.page ?? 1);
    const pageSize = Number(req.query.pageSize ?? 20);
    const action = typeof req.query.action === 'string' ? req.query.action : undefined;

    const result = listAuditLogs(db, { page, pageSize, action });
    sendOk(res, result.items, 200, {
      page: result.page,
      pageSize: result.pageSize,
      total: result.total,
    });
  });

  return router;
}
