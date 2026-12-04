import type { NextFunction, Request, Response } from 'express';
import type { SqliteDb } from '../db/sqlite';
import { createTask, deleteTask, listTasks, updateTask } from '../services/taskService';
import { sendOk } from '../utils/response';

export function createTasksController(db: SqliteDb) {
  return {
    list(req: Request, res: Response, next: NextFunction): void {
      try {
        const projectId =
          typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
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
      } catch (err) {
        next(err);
      }
    },

    create(req: Request, res: Response, next: NextFunction): void {
      try {
        const task = createTask(
          db,
          req.auth!.organizationId!,
          req.body,
          { userId: req.auth!.userId, email: req.auth!.email, fullName: req.auth!.fullName },
          req.requestId,
        );
        sendOk(res, task, 201);
      } catch (err) {
        next(err);
      }
    },

    update(req: Request, res: Response, next: NextFunction): void {
      try {
        const task = updateTask(
          db,
          req.auth!.organizationId!,
          String(req.params.taskId),
          req.body,
          {
            userId: req.auth!.userId,
            email: req.auth!.email,
            fullName: req.auth!.fullName,
            role: req.auth!.role,
          },
          req.requestId,
        );
        sendOk(res, task);
      } catch (err) {
        next(err);
      }
    },

    remove(req: Request, res: Response, next: NextFunction): void {
      try {
        deleteTask(
          db,
          req.auth!.organizationId!,
          String(req.params.taskId),
          { userId: req.auth!.userId, email: req.auth!.email, fullName: req.auth!.fullName },
          req.requestId,
        );
        sendOk(res, { deleted: true });
      } catch (err) {
        next(err);
      }
    },
  };
}
