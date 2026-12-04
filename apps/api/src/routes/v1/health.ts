import { Router } from 'express';
import type { SqliteDb } from '../../db/sqlite';
import { getHttpMetricsSnapshot } from '../../middleware/metrics';
import { getRealtimeStats } from '../../services/realtimeService';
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

  router.get('/metrics', (req, res, next) => {
    try {
      const mem = process.memoryUsage();
      const httpStats = getHttpMetricsSnapshot();
      const rtStats = getRealtimeStats();
      const queueRows = db
        .prepare('SELECT status, COUNT(*) AS cnt FROM background_jobs GROUP BY status')
        .all() as { status: string; cnt: number }[];
      const queueDepth: Record<string, number> = {
        pending: 0,
        processing: 0,
        completed: 0,
        dead_letter: 0,
      };
      for (const row of queueRows) {
        queueDepth[row.status] = Number(row.cnt);
      }

      if (req.query.format === 'prometheus' || req.header('accept')?.includes('text/plain')) {
        const lines = [
          `# TYPE worksphere_uptime_seconds gauge`,
          `worksphere_uptime_seconds ${Math.floor(process.uptime())}`,
          `# TYPE worksphere_process_resident_memory_bytes gauge`,
          `worksphere_process_resident_memory_bytes ${mem.rss}`,
          `# TYPE worksphere_http_requests_total counter`,
          `worksphere_http_requests_total ${httpStats.requestsTotal}`,
          `# TYPE worksphere_http_server_errors_total counter`,
          `worksphere_http_server_errors_total ${httpStats.serverErrorsTotal}`,
          `# TYPE worksphere_realtime_subscribers gauge`,
          `worksphere_realtime_subscribers ${rtStats.activeSubscribers}`,
          `# TYPE worksphere_jobs_dead_letter gauge`,
          `worksphere_jobs_dead_letter ${queueDepth.dead_letter}`,
        ];
        res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
        res.status(200).send(lines.join('\n') + '\n');
        return;
      }

      sendOk(res, {
        service: 'worksphere-api',
        uptimeSeconds: Math.floor(process.uptime()),
        memoryRssBytes: mem.rss,
        http: httpStats,
        realtime: rtStats,
        queueDepth,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
