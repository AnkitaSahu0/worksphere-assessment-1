import type { NextFunction, Request, Response } from 'express';
import type { SqliteDb } from '../db/sqlite';
import {
  createProject,
  getProjectById,
  listProjects,
  updateProject,
} from '../services/projectService';
import { sendOk } from '../utils/response';

export function createProjectsController(db: SqliteDb) {
  return {
    list(req: Request, res: Response, next: NextFunction): void {
      try {
        const status = typeof req.query.status === 'string' ? req.query.status : undefined;
        const q = typeof req.query.q === 'string' ? req.query.q : undefined;
        const projects = listProjects(db, req.auth!.organizationId!, { status, q });
        sendOk(res, projects, 200, { total: projects.length });
      } catch (err) {
        next(err);
      }
    },

    getById(req: Request, res: Response, next: NextFunction): void {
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
    },

    create(req: Request, res: Response, next: NextFunction): void {
      try {
        const project = createProject(
          db,
          req.auth!.organizationId!,
          req.body,
          { userId: req.auth!.userId, email: req.auth!.email, fullName: req.auth!.fullName },
          req.requestId,
        );
        sendOk(res, project, 201);
      } catch (err) {
        next(err);
      }
    },

    update(req: Request, res: Response, next: NextFunction): void {
      try {
        const project = updateProject(
          db,
          req.auth!.organizationId!,
          String(req.params.projectId),
          req.body,
          { userId: req.auth!.userId, email: req.auth!.email, fullName: req.auth!.fullName },
          req.requestId,
        );
        sendOk(res, project);
      } catch (err) {
        next(err);
      }
    },
  };
}
