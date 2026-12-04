import type { NextFunction, Request, Response } from 'express';
import type { SqliteDb } from '../db/sqlite';
import {
  addTeamMember,
  createTeam,
  deleteTeam,
  getTeamById,
  listTeams,
  removeTeamMember,
} from '../services/teamService';
import { sendOk } from '../utils/response';

export function createTeamsController(db: SqliteDb) {
  return {
    list(req: Request, res: Response, next: NextFunction): void {
      try {
        const teams = listTeams(db, req.auth!.organizationId!);
        sendOk(res, teams, 200, { total: teams.length });
      } catch (err) {
        next(err);
      }
    },

    getById(req: Request, res: Response, next: NextFunction): void {
      try {
        const team = getTeamById(db, req.auth!.organizationId!, String(req.params.teamId));
        sendOk(res, team);
      } catch (err) {
        next(err);
      }
    },

    create(req: Request, res: Response, next: NextFunction): void {
      try {
        const team = createTeam(
          db,
          req.auth!.organizationId!,
          req.body,
          {
            userId: req.auth!.userId,
            email: req.auth!.email,
            fullName: req.auth!.fullName,
          },
          req.requestId,
        );
        sendOk(res, team, 201);
      } catch (err) {
        next(err);
      }
    },

    addMember(req: Request, res: Response, next: NextFunction): void {
      try {
        const updated = addTeamMember(
          db,
          req.auth!.organizationId!,
          String(req.params.teamId),
          req.body.userId,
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

    removeMember(req: Request, res: Response, next: NextFunction): void {
      try {
        const updated = removeTeamMember(
          db,
          req.auth!.organizationId!,
          String(req.params.teamId),
          String(req.params.userId),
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
        deleteTeam(
          db,
          req.auth!.organizationId!,
          String(req.params.teamId),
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
