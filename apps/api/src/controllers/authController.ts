import type { NextFunction, Request, Response } from 'express';
import type { AppConfig } from '../config/env';
import type { SqliteDb } from '../db/sqlite';
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  extractAccessToken,
} from '../middleware/auth';
import {
  acceptOrganizationInvitation,
  changeUserPassword,
  getAuthUserById,
  listUserSessions,
  loginWithCredentials,
  registerOrganizationAndOwner,
  revokeAllUserSessions,
  revokeSessionTokens,
  revokeSingleSession,
  rotateRefreshToken,
  type SessionClientMeta,
} from '../services/authService';
import { sendOk } from '../utils/response';

function setAuthCookies(
  res: Response,
  config: AppConfig,
  accessToken: string,
  refreshToken: string,
): void {
  res.cookie(ACCESS_COOKIE_NAME, accessToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
    maxAge: 15 * 60 * 1000,
  });
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
    maxAge: config.jwtRefreshTtlDays * 24 * 60 * 60 * 1000,
  });
}

function clearAuthCookies(res: Response, config: AppConfig): void {
  res.clearCookie(ACCESS_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
  });
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
  });
}

function extractClientMeta(req: Request): SessionClientMeta {
  return {
    userAgent: req.header('user-agent') ?? '',
    ipAddress: req.ip ?? '',
  };
}

export function createAuthController(config: AppConfig, db: SqliteDb) {
  return {
    login(req: Request, res: Response, next: NextFunction): void {
      try {
        const result = loginWithCredentials(db, config, {
          email: req.body.email,
          password: req.body.password,
          requestId: req.requestId,
          meta: extractClientMeta(req),
        });
        setAuthCookies(res, config, result.accessToken, result.refreshToken);
        sendOk(res, {
          user: result.user,
          accessToken: result.accessToken,
          refreshToken: result.refreshToken,
        });
      } catch (err) {
        next(err);
      }
    },

    registerOrganization(req: Request, res: Response, next: NextFunction): void {
      try {
        const result = registerOrganizationAndOwner(
          db,
          config,
          req.body,
          req.requestId,
          extractClientMeta(req),
        );
        setAuthCookies(res, config, result.accessToken, result.refreshToken);
        sendOk(
          res,
          {
            user: result.user,
            accessToken: result.accessToken,
            refreshToken: result.refreshToken,
          },
          201,
        );
      } catch (err) {
        next(err);
      }
    },

    acceptInvite(req: Request, res: Response, next: NextFunction): void {
      try {
        const result = acceptOrganizationInvitation(
          db,
          config,
          req.body,
          req.requestId,
          extractClientMeta(req),
        );
        setAuthCookies(res, config, result.accessToken, result.refreshToken);
        sendOk(
          res,
          {
            user: result.user,
            accessToken: result.accessToken,
            refreshToken: result.refreshToken,
          },
          201,
        );
      } catch (err) {
        next(err);
      }
    },

    refresh(req: Request, res: Response, next: NextFunction): void {
      try {
        const tokenFromBody =
          typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : undefined;
        const tokenFromCookie =
          typeof req.cookies?.[REFRESH_COOKIE_NAME] === 'string'
            ? req.cookies[REFRESH_COOKIE_NAME]
            : undefined;
        const rawToken = tokenFromBody ?? tokenFromCookie;

        const result = rotateRefreshToken(
          db,
          config,
          rawToken,
          req.requestId,
          extractClientMeta(req),
        );
        setAuthCookies(res, config, result.accessToken, result.refreshToken);
        sendOk(res, {
          user: result.user,
          accessToken: result.accessToken,
          refreshToken: result.refreshToken,
        });
      } catch (err) {
        next(err);
      }
    },

    logout(req: Request, res: Response): void {
      const tokenFromBody =
        typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : undefined;
      const tokenFromCookie =
        typeof req.cookies?.[REFRESH_COOKIE_NAME] === 'string'
          ? req.cookies[REFRESH_COOKIE_NAME]
          : undefined;
      const rawAccessToken = extractAccessToken(req);

      revokeSessionTokens(db, config, {
        rawRefreshToken: tokenFromBody ?? tokenFromCookie,
        rawAccessToken,
        actor: req.auth,
        requestId: req.requestId,
      });
      clearAuthCookies(res, config);
      sendOk(res, { loggedOut: true });
    },

    logoutAll(req: Request, res: Response): void {
      revokeAllUserSessions(
        db,
        {
          userId: req.auth!.userId,
          email: req.auth!.email,
          organizationId: req.auth!.organizationId,
        },
        req.requestId,
      );
      clearAuthCookies(res, config);
      sendOk(res, { loggedOutAll: true });
    },

    me(req: Request, res: Response, next: NextFunction): void {
      try {
        const user = getAuthUserById(db, req.auth!.userId);
        sendOk(res, { user });
      } catch (err) {
        next(err);
      }
    },

    listSessions(req: Request, res: Response): void {
      const currentRefreshToken =
        typeof req.cookies?.[REFRESH_COOKIE_NAME] === 'string'
          ? req.cookies[REFRESH_COOKIE_NAME]
          : undefined;
      const sessions = listUserSessions(db, req.auth!.userId, currentRefreshToken);
      sendOk(res, sessions, 200, { total: sessions.length });
    },

    revokeSession(req: Request, res: Response, next: NextFunction): void {
      try {
        revokeSingleSession(
          db,
          req.auth!.userId,
          String(req.params.sessionId),
          {
            email: req.auth!.email,
            organizationId: req.auth!.organizationId,
          },
          req.requestId,
        );
        sendOk(res, { revoked: true });
      } catch (err) {
        next(err);
      }
    },

    changePassword(req: Request, res: Response, next: NextFunction): void {
      try {
        const result = changeUserPassword(
          db,
          config,
          req.auth!.userId,
          req.body,
          req.requestId,
          extractClientMeta(req),
        );
        setAuthCookies(res, config, result.accessToken, result.refreshToken);
        sendOk(res, {
          changed: true,
          user: result.user,
          accessToken: result.accessToken,
          refreshToken: result.refreshToken,
        });
      } catch (err) {
        next(err);
      }
    },
  };
}
