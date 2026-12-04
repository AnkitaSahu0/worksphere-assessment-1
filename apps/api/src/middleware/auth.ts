import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { hasPermission, type Permission, type UserRole } from '@worksphere/shared';
import type { AppConfig } from '../config/env';
import type { SqliteDb } from '../db/sqlite';
import { forbidden, unauthorized } from '../utils/errors';

export interface AuthContext {
  userId: string;
  email: string;
  fullName: string;
  role: UserRole;
  organizationId: string | null;
  tokenVersion: number;
  jti?: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export interface JwtAccessPayload {
  sub: string;
  email: string;
  role: UserRole;
  organizationId: string | null;
  jti?: string;
  tv?: number;
  exp?: number;
  type: 'access';
}

export const ACCESS_COOKIE_NAME = 'ws_access';
export const REFRESH_COOKIE_NAME = 'ws_refresh';

export function extractAccessToken(req: Request): string | null {
  const authHeader = req.header('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookieToken = req.cookies?.[ACCESS_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.length > 0) {
    return cookieToken;
  }
  return null;
}

export function createAuthMiddleware(config: AppConfig, db: SqliteDb) {
  return function requireAuth(req: Request, _res: Response, next: NextFunction): void {
    const token = extractAccessToken(req);
    if (!token) {
      next(unauthorized('Authentication credentials are required', 'AUTH_REQUIRED'));
      return;
    }

    try {
      const payload = jwt.verify(token, config.jwtAccessSecret) as JwtAccessPayload;
      if (payload.type !== 'access' || !payload.sub) {
        next(unauthorized('Invalid authentication token', 'INVALID_TOKEN'));
        return;
      }

      if (payload.jti) {
        const revoked = db
          .prepare('SELECT jti FROM revoked_access_tokens WHERE jti = ?')
          .get(payload.jti);
        if (revoked) {
          next(unauthorized('Access token has been revoked. Please sign in again.', 'ACCESS_REVOKED'));
          return;
        }
      }

      const userRow = db
        .prepare(
          `SELECT u.id, u.email, u.full_name, u.role, u.status, u.organization_id,
                  u.token_version, o.status AS org_status
           FROM users u
           LEFT JOIN organizations o ON o.id = u.organization_id
           WHERE u.id = ?`,
        )
        .get(payload.sub) as
        | {
            id: string;
            email: string;
            full_name: string;
            role: UserRole;
            status: string;
            organization_id: string | null;
            token_version: number;
            org_status: string | null;
          }
        | undefined;

      if (!userRow || userRow.status !== 'active') {
        next(unauthorized('User account is inactive or no longer exists', 'ACCOUNT_INACTIVE'));
        return;
      }

      if (payload.tv !== undefined && payload.tv !== userRow.token_version) {
        next(unauthorized('Session has been revoked. Please sign in again.', 'SESSION_REVOKED'));
        return;
      }

      if (userRow.organization_id && userRow.org_status !== 'active') {
        next(forbidden('Your organization is currently suspended', 'ORG_SUSPENDED'));
        return;
      }

      // Always resolve authoritative role & tenant scope from the database, never trusting JWT claims alone.
      req.auth = {
        userId: userRow.id,
        email: userRow.email,
        fullName: userRow.full_name,
        role: userRow.role,
        organizationId: userRow.organization_id,
        tokenVersion: userRow.token_version,
        jti: payload.jti,
      };
      next();
    } catch {
      next(unauthorized('Authentication token is invalid or expired', 'TOKEN_EXPIRED'));
    }
  };
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(unauthorized());
      return;
    }
    if (!allowedRoles.includes(req.auth.role)) {
      next(
        forbidden(
          `Role '${req.auth.role}' is not authorized to access this resource`,
          'ROLE_FORBIDDEN',
        ),
      );
      return;
    }
    next();
  };
}

export function requirePermission(permission: Permission) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(unauthorized());
      return;
    }
    if (!hasPermission(req.auth.role, permission)) {
      next(
        forbidden(
          `Missing required permission '${permission}' for role '${req.auth.role}'`,
          'PERMISSION_FORBIDDEN',
        ),
      );
      return;
    }
    next();
  };
}

export function requireTenantContext(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) {
    next(unauthorized());
    return;
  }
  if (!req.auth.organizationId) {
    next(
      forbidden(
        'Organization-scoped endpoint requires an organization membership',
        'TENANT_CONTEXT_REQUIRED',
      ),
    );
    return;
  }
  next();
}
