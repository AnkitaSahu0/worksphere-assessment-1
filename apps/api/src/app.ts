import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express, Router } from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import YAML from 'yaml';
import type { AppConfig } from './config/env';
import type { SqliteDb } from './db/sqlite';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { metricsMiddleware } from './middleware/metrics';
import { requestIdMiddleware } from './middleware/requestId';
import { createActivityRouter } from './routes/v1/activity';
import { createAnalyticsRouter } from './routes/v1/analytics';
import { createAttachmentsRouter } from './routes/v1/attachments';
import { createAuthRouter } from './routes/v1/auth';
import { createCommentsRouter } from './routes/v1/comments';
import { createHealthRouter } from './routes/v1/health';
import { createIntegrationsRouter } from './routes/v1/integrations';
import { createJobsRouter, createRealtimeRouter } from './routes/v1/jobs';
import { createMilestonesRouter } from './routes/v1/milestones';
import { createOrgRouter } from './routes/v1/org';
import { createPlatformRouter } from './routes/v1/platform';
import { createProjectsRouter } from './routes/v1/projects';
import { createTasksRouter } from './routes/v1/tasks';
import { createTeamsRouter } from './routes/v1/teams';

function resolveOpenApiDocument(): Record<string, unknown> | null {
  const candidates = [
    path.resolve(process.cwd(), 'docs/openapi.yaml'),
    path.resolve(process.cwd(), '../../docs/openapi.yaml'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      const content = fs.readFileSync(candidate, 'utf8');
      return YAML.parse(content) as Record<string, unknown>;
    }
  }
  return null;
}

export function createApp(config: AppConfig, db: SqliteDb): Express {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: config.corsOrigin,
      credentials: true,
    }),
  );
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    }),
  );
  app.use(cookieParser());
  app.use(requestIdMiddleware);
  app.use(metricsMiddleware);

  const openApiDoc = resolveOpenApiDocument();
  if (openApiDoc) {
    app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiDoc));
  }

  const v1 = Router();
  v1.get('/openapi.json', (_req, res) => {
    if (!openApiDoc) {
      res.status(404).json({
        error: {
          code: 'OPENAPI_SPEC_NOT_FOUND',
          message: 'OpenAPI specification document is unavailable',
          requestId: res.req.requestId,
        },
      });
      return;
    }
    res.status(200).json(openApiDoc);
  });
  v1.use('/', createHealthRouter(db));
  v1.use('/auth', createAuthRouter(config, db));
  v1.use('/platform', createPlatformRouter(config, db));
  v1.use('/org', createOrgRouter(config, db));
  v1.use('/teams', createTeamsRouter(config, db));
  v1.use('/projects', createProjectsRouter(config, db));
  v1.use('/milestones', createMilestonesRouter(config, db));
  v1.use('/tasks', createTasksRouter(config, db));
  v1.use('/comments', createCommentsRouter(config, db));
  v1.use('/attachments', createAttachmentsRouter(config, db));
  v1.use('/activity', createActivityRouter(config, db));
  v1.use('/analytics', createAnalyticsRouter(config, db));
  v1.use('/jobs', createJobsRouter(config, db));
  v1.use('/realtime', createRealtimeRouter(config, db));
  v1.use('/integrations', createIntegrationsRouter(config, db));

  app.use('/api/v1', v1);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
