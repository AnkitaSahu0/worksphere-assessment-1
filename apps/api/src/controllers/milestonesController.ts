import type { NextFunction, Request, Response } from 'express';
import type { SqliteDb } from '../db/sqlite';
import {
  createMilestone,
  deleteMilestone,
  listMilestones,
  updateMilestone,
} from '../services/milestoneService';
import { sendOk } from '../utils/response';

export function createMilestonesController(db: SqliteDb) {
  return {
    listByOrg(req: Request, res: Response, next: NextFunction): void {
      try {
        const projectId =
          typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
        const milestones = listMilestones(db, req.auth!.organizationId!, projectId);
        sendOk(res, milestones, 200, { total: milestones.length });
      } catch (err) {
        next(err);
      }
    },

    listByProject(req: Request, res: Response, next: NextFunction): void {
      try {
        const milestones = listMilestones(
          db,
          req.auth!.organizationId!,
          String(req.params.projectId),
        );
        sendOk(res, milestones, 200, { total: milestones.length });
      } catch (err) {
        next(err);
      }
    },

    createForProject(req: Request, res: Response, next: NextFunction): void {
      try {
        const milestone = createMilestone(
          db,
          req.auth!.organizationId!,
          String(req.params.projectId),
          req.body,
          {
            userId: req.auth!.userId,
            email: req.auth!.email,
            fullName: req.auth!.fullName,
          },
          req.requestId,
        );
        sendOk(res, milestone, 201);
      } catch (err) {
        next(err);
      }
    },

    update(req: Request, res: Response, next: NextFunction): void {
      try {
        const updated = updateMilestone(
          db,
          req.auth!.organizationId!,
          String(req.params.milestoneId),
          req.body,
          {
            userId: req.auth!.userId,
            email: req.auth!.email,
            fullName: req.auth!.fullName,
          },
          req.requestId,
        );
        sendOk(res, updated);
      } catch (err) {
        next(err);
      }
    },

    remove(req: Request, res: Response, next: NextFunction): void {
      try {
        deleteMilestone(
          db,
          req.auth!.organizationId!,
          String(req.params.milestoneId),
          {
            userId: req.auth!.userId,
            email: req.auth!.email,
            fullName: req.auth!.fullName,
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
