import { Router } from 'express';
import { createTaskSchema, updateTaskSchema } from '@worksphere/shared';
import type { AppConfig } from '../../config/env';
import type { SqliteDb } from '../../db/sqlite';
import {
  createAuthMiddleware,
  requirePermission,
  requireTenantContext,
} from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { createTask, deleteTask, listTasks, updateTask } from '../../services/taskService';
import { sendOk } from '../../utils/response';

export function createTasksRouter(config: AppConfig, db: SqliteDb): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config, db);

  router.use(requireAuth, requireTenantContext);

  router.get('/', requirePermission('org:tasks:read'), (req, res) => {
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const assigneeId =
      req.query.assigneeId === 'me'
        ? req.auth!.userId
        : typeof req.query.assigneeId === 'string'
          ? req.query.assigneeId
          : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;

    const tasks = listTasks(db, req.auth!.organizationId!, {
      projectId,
      status,
      assigneeId,
      q,
    });
    sendOk(res, tasks, 200, { total: tasks.length });
  });

  router.post(
    '/',
    requirePermission('org:tasks:write'),
    validateBody(createTaskSchema),
    (req, res, next) => {
      try {
        const task = createTask(
          db,
          req.auth!.organizationId!,
          req.body,
          { userId: req.auth!.userId, email: req.auth!.email },
          req.requestId,
        );
        sendOk(res, task, 201);
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/:taskId',
    requirePermission('org:tasks:update_assigned'),
    validateBody(updateTaskSchema),
    (req, res, next) => {
      try {
        const task = updateTask(
          db,
          req.auth!.organizationId!,
          String(req.params.taskId),
          req.body,
          {
            userId: req.auth!.userId,
            email: req.auth!.email,
            role: req.auth!.role,
          },
          req.requestId,
        );
        sendOk(res, task);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/:taskId',
    requirePermission('org:tasks:write'),
    (req, res, next) => {
      try {
        deleteTask(
          db,
          req.auth!.organizationId!,
          String(req.params.taskId),
          { userId: req.auth!.userId, email: req.auth!.email },
          req.requestId,
        );
        sendOk(res, { deleted: true });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
