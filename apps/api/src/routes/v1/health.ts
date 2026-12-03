import { Router } from 'express';
import type { SqliteDb } from '../../db/sqlite';
import { sendOk } from '../../utils/response';

export function createHealthRouter(db: SqliteDb): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    sendOk(res, {
      status: 'ok',
      service: 'worksphere-api',
      version: 'v1',
      uptimeSeconds: Math.floor(process.uptime()),
    });
  });

  router.get('/ready', (_req, res, next) => {
    try {
      const row = db.prepare('SELECT 1 AS ok').get() as { ok: number } | undefined;
      if (!row || row.ok !== 1) {
        res.status(503).json({
          error: {
            code: 'SERVICE_UNAVAILABLE',
            message: 'Database readiness check failed',
            requestId: res.req.requestId,
          },
        });
        return;
      }
      sendOk(res, { status: 'ready', database: 'connected' });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
