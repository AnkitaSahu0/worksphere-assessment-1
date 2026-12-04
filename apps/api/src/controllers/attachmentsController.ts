import type { NextFunction, Request, Response } from 'express';
import type { SqliteDb } from '../db/sqlite';
import {
  createTaskAttachment,
  deleteTaskAttachment,
  listTaskAttachments,
} from '../services/attachmentService';
import { sendOk } from '../utils/response';

export function createAttachmentsController(db: SqliteDb) {
  return {
    listByTask(req: Request, res: Response, next: NextFunction): void {
      try {
        const attachments = listTaskAttachments(
          db,
          req.auth!.organizationId!,
          String(req.params.taskId),
        );
        sendOk(res, attachments, 200, { total: attachments.length });
      } catch (err) {
        next(err);
      }
    },

    createForTask(req: Request, res: Response, next: NextFunction): void {
      try {
        const created = createTaskAttachment(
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
        sendOk(res, created, 201);
      } catch (err) {
        next(err);
      }
    },

    remove(req: Request, res: Response, next: NextFunction): void {
      try {
        deleteTaskAttachment(
          db,
          req.auth!.organizationId!,
          String(req.params.attachmentId),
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
