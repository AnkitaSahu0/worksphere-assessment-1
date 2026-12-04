import type { NextFunction, Request, Response } from 'express';
import type { SqliteDb } from '../db/sqlite';
import {
  createTaskComment,
  deleteTaskComment,
  listTaskComments,
} from '../services/commentService';
import { sendOk } from '../utils/response';

export function createCommentsController(db: SqliteDb) {
  return {
    listByTask(req: Request, res: Response, next: NextFunction): void {
      try {
        const comments = listTaskComments(
          db,
          req.auth!.organizationId!,
          String(req.params.taskId),
        );
        sendOk(res, comments, 200, { total: comments.length });
      } catch (err) {
        next(err);
      }
    },

    createForTask(req: Request, res: Response, next: NextFunction): void {
      try {
        const comment = createTaskComment(
          db,
          req.auth!.organizationId!,
          String(req.params.taskId),
          req.body,
          {
            userId: req.auth!.userId,
            email: req.auth!.email,
            fullName: req.auth!.fullName,
          },
          req.requestId,
        );
        sendOk(res, comment, 201);
      } catch (err) {
        next(err);
      }
    },

    remove(req: Request, res: Response, next: NextFunction): void {
      try {
        deleteTaskComment(
          db,
          req.auth!.organizationId!,
          String(req.params.commentId),
          {
            userId: req.auth!.userId,
            email: req.auth!.email,
            fullName: req.auth!.fullName,
            role: req.auth!.role,
          },
          req.requestId,
        );
        sendOk(res, { deleted: true });
      } catch (err) {
        next(err);
      }
    },
  };
}
