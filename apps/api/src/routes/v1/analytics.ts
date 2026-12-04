import { Router } from 'express';
import type { AppConfig } from '../../config/env';
import type { SqliteDb } from '../../db/sqlite';
import {
  createAuthMiddleware,
  requirePermission,
  requireTenantContext,
} from '../../middleware/auth';
import {
  exportTaskActivityCsv,
  getOrganizationAnalyticsSummary,
} from '../../services/analyticsProxyService';
import { sendOk } from '../../utils/response';

export function createAnalyticsRouter(config: AppConfig, db: SqliteDb): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config, db);

  router.use(requireAuth, requireTenantContext);

  router.get('/summary', requirePermission('org:analytics:read'), async (req, res, next) => {
    try {
      const summary = await getOrganizationAnalyticsSummary(
        db,
        config,
        req.auth!.organizationId!,
      );
      sendOk(res, summary);
    } catch (err) {
      next(err);
    }
  });

  router.get('/export.csv', requirePermission('org:analytics:read'), (req, res) => {
    const csv = exportTaskActivityCsv(db, req.auth!.organizationId!);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="worksphere-task-activity.csv"',
    );
    res.status(200).send(csv);
  });

  return router;
}
