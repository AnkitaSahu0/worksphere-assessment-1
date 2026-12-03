import { Router, type Response } from 'express';
import {
  acceptInvitationSchema,
  loginSchema,
  registerOrganizationSchema,
} from '@worksphere/shared';
import type { AppConfig } from '../../config/env';
import type { SqliteDb } from '../../db/sqlite';
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  createAuthMiddleware,
} from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import {
  acceptOrganizationInvitation,
  getAuthUserById,
  loginWithCredentials,
  registerOrganizationAndOwner,
  revokeRefreshToken,
  rotateRefreshToken,
} from '../../services/authService';
import { sendOk } from '../../utils/response';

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

export function createAuthRouter(config: AppConfig, db: SqliteDb): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config, db);

  router.post('/login', validateBody(loginSchema), (req, res, next) => {
    try {
      const result = loginWithCredentials(db, config, {
        email: req.body.email,
        password: req.body.password,
        requestId: req.requestId,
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
  });

  router.post(
    '/register-organization',
    validateBody(registerOrganizationSchema),
    (req, res, next) => {
      try {
        const result = registerOrganizationAndOwner(db, config, req.body, req.requestId);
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
  );

  router.post(
    '/accept-invite',
    validateBody(acceptInvitationSchema),
    (req, res, next) => {
      try {
        const result = acceptOrganizationInvitation(db, config, req.body, req.requestId);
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
  );

  router.post('/refresh', (req, res, next) => {
    try {
      const tokenFromBody =
        typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : undefined;
      const tokenFromCookie =
        typeof req.cookies?.[REFRESH_COOKIE_NAME] === 'string'
          ? req.cookies[REFRESH_COOKIE_NAME]
          : undefined;
      const rawToken = tokenFromBody ?? tokenFromCookie;

      const result = rotateRefreshToken(db, config, rawToken, req.requestId);
      setAuthCookies(res, config, result.accessToken, result.refreshToken);
      sendOk(res, {
        user: result.user,
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', (req, res) => {
    const tokenFromBody =
      typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : undefined;
    const tokenFromCookie =
      typeof req.cookies?.[REFRESH_COOKIE_NAME] === 'string'
        ? req.cookies[REFRESH_COOKIE_NAME]
        : undefined;

    revokeRefreshToken(db, tokenFromBody ?? tokenFromCookie, req.auth, req.requestId);
    clearAuthCookies(res, config);
    sendOk(res, { loggedOut: true });
  });

  router.get('/me', requireAuth, (req, res, next) => {
    try {
      const user = getAuthUserById(db, req.auth!.userId);
      sendOk(res, { user });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
