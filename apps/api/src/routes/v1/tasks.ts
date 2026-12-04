import { Router } from 'express';
import { createCommentSchema, createTaskSchema, updateTaskSchema } from '@worksphere/shared';
import type { AppConfig } from '../../config/env';
import { createCommentsController } from '../../controllers/commentsController';
import { createTasksController } from '../../controllers/tasksController';
import type { SqliteDb } from '../../db/sqlite';
import {
  createAuthMiddleware,
  requirePermission,
  requireTenantContext,
} from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';

export function createTasksRouter(config: AppConfig, db: SqliteDb): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config, db);
  const tasksController = createTasksController(db);
  const commentsController = createCommentsController(db);

  router.use(requireAuth, requireTenantContext);

  router.get('/', requirePermission('org:tasks:read'), tasksController.list);
  router.post(
    '/',
    requirePermission('org:tasks:write'),
    validateBody(createTaskSchema),
    tasksController.create,
  );
  router.patch(
    '/:taskId',
    requirePermission('org:tasks:update_assigned'),
    validateBody(updateTaskSchema),
    tasksController.update,
  );
  router.delete('/:taskId', requirePermission('org:tasks:write'), tasksController.remove);

  // Task-scoped Comments
  router.get(
    '/:taskId/comments',
    requirePermission('org:comments:read'),
    commentsController.listByTask,
  );
  router.post(
    '/:taskId/comments',
    requirePermission('org:comments:write'),
    validateBody(createCommentSchema),
    commentsController.createForTask,
  );

  return router;
}
