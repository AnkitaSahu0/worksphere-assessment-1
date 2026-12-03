import { Router } from 'express';
import { createProjectSchema, updateProjectSchema } from '@worksphere/shared';
import type { AppConfig } from '../../config/env';
import type { SqliteDb } from '../../db/sqlite';
import {
  createAuthMiddleware,
  requirePermission,
  requireTenantContext,
} from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import {
  createProject,
  getProjectById,
  listProjects,
  updateProject,
} from '../../services/projectService';
import { sendOk } from '../../utils/response';

export function createProjectsRouter(config: AppConfig, db: SqliteDb): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config, db);

  router.use(requireAuth, requireTenantContext);

  router.get('/', requirePermission('org:projects:read'), (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const projects = listProjects(db, req.auth!.organizationId!, { status, q });
    sendOk(res, projects, 200, { total: projects.length });
  });

  router.get('/:projectId', requirePermission('org:projects:read'), (req, res, next) => {
    try {
      const project = getProjectById(
        db,
        req.auth!.organizationId!,
        String(req.params.projectId),
      );
      sendOk(res, project);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/',
    requirePermission('org:projects:write'),
    validateBody(createProjectSchema),
    (req, res, next) => {
      try {
        const project = createProject(
          db,
          req.auth!.organizationId!,
          req.body,
          { userId: req.auth!.userId, email: req.auth!.email },
          req.requestId,
        );
        sendOk(res, project, 201);
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/:projectId',
    requirePermission('org:projects:write'),
    validateBody(updateProjectSchema),
    (req, res, next) => {
      try {
        const project = updateProject(
          db,
          req.auth!.organizationId!,
          String(req.params.projectId),
          req.body,
          { userId: req.auth!.userId, email: req.auth!.email },
          req.requestId,
        );
        sendOk(res, project);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
