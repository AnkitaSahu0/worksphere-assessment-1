import type { NextFunction, Request, Response } from 'express';
import type { SqliteDb } from '../db/sqlite';
import { listActivityHistory } from '../services/activityService';
import { sendOk } from '../utils/response';

export function createActivityController(db: SqliteDb) {
  return {
    list(req: Request, res: Response, next: NextFunction): void {
      try {
        const page = Number(req.query.page ?? 1);
        const pageSize = Number(req.query.pageSize ?? 25);
        const entityType =
          typeof req.query.entityType === 'string' ? req.query.entityType : undefined;
        const entityId = typeof req.query.entityId === 'string' ? req.query.entityId : undefined;

        const result = listActivityHistory(db, {
          organizationId: req.auth!.organizationId!,
          entityType,
          entityId,
          page,
          pageSize,
        });

        sendOk(res, result.items, 200, {
          page: result.page,
          pageSize: result.pageSize,
          total: result.total,
        });
      } catch (err) {
        next(err);
      }
    },
  };
}
