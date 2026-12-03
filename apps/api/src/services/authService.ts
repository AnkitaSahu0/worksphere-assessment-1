import crypto from 'node:crypto';
import jwt, { type SignOptions } from 'jsonwebtoken';
import type { AuthUser, UserRole } from '@worksphere/shared';
import type { AppConfig } from '../config/env';
import { hashToken, verifyPassword } from '../db/password';
import { type SqliteDb, withTransaction } from '../db/sqlite';
import { forbidden, unauthorized } from '../utils/errors';
import { recordAuditLog } from './auditService';

interface UserJoinRow {
  id: string;
  organization_id: string | null;
  organization_name: string | null;
  organization_slug: string | null;
  organization_status: string | null;
  email: string;
  full_name: string;
  password_hash: string;
  role: UserRole;
  status: string;
  job_title: string;
}

function toAuthUser(row: UserJoinRow): AuthUser {
  return {
    id: row.id,
    organizationId: row.organization_id,
    organizationName: row.organization_name,
    organizationSlug: row.organization_slug,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    jobTitle: row.job_title,
  };
}

function signAccessToken(user: AuthUser, config: AppConfig): string {
  const options: SignOptions = {
    expiresIn: config.jwtAccessTtl as SignOptions['expiresIn'],
  };
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
      organizationId: user.organizationId,
      type: 'access',
    },
    config.jwtAccessSecret,
    options,
  );
}

function issueRefreshToken(db: SqliteDb, userId: string, config: AppConfig): string {
  const rawToken = crypto.randomBytes(48).toString('base64url');
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(
    Date.now() + config.jwtRefreshTtlDays * 24 * 60 * 60 * 1000,
  ).toISOString();

  db.prepare(
    'INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)',
  ).run(crypto.randomUUID(), userId, tokenHash, expiresAt);

  return rawToken;
}

export function loginWithCredentials(
  db: SqliteDb,
  config: AppConfig,
  input: { email: string; password: string; requestId: string },
): { user: AuthUser; accessToken: string; refreshToken: string } {
  const normalizedEmail = input.email.trim().toLowerCase();
  const row = db
    .prepare(
      `SELECT u.id, u.organization_id, o.name AS organization_name, o.slug AS organization_slug,
              o.status AS organization_status, u.email, u.full_name, u.password_hash,
              u.role, u.status, u.job_title
       FROM users u
       LEFT JOIN organizations o ON o.id = u.organization_id
       WHERE lower(u.email) = ?`,
    )
    .get(normalizedEmail) as UserJoinRow | undefined;

  if (!row || !verifyPassword(input.password, row.password_hash)) {
    throw unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  if (row.status !== 'active') {
    throw forbidden('This user account has been deactivated', 'ACCOUNT_INACTIVE');
  }

  if (row.organization_id && row.organization_status !== 'active') {
    throw forbidden(
      'This organization is currently suspended. Contact your platform administrator.',
      'ORG_SUSPENDED',
    );
  }

  const user = toAuthUser(row);
  const accessToken = signAccessToken(user, config);
  const refreshToken = issueRefreshToken(db, user.id, config);

  recordAuditLog(db, {
    organizationId: user.organizationId,
    actorId: user.id,
    actorEmail: user.email,
    action: 'USER_SIGNED_IN',
    resourceType: 'session',
    resourceId: user.id,
    metadata: { role: user.role },
    requestId: input.requestId,
  });

  return { user, accessToken, refreshToken };
}

export function rotateRefreshToken(
  db: SqliteDb,
  config: AppConfig,
  rawRefreshToken: string | undefined,
  requestId: string,
): { user: AuthUser; accessToken: string; refreshToken: string } {
  if (!rawRefreshToken) {
    throw unauthorized('Refresh token is missing', 'REFRESH_MISSING');
  }

  const tokenHash = hashToken(rawRefreshToken);
  const tokenRow = db
    .prepare(
      'SELECT id, user_id, expires_at, revoked_at FROM refresh_tokens WHERE token_hash = ?',
    )
    .get(tokenHash) as
    | { id: string; user_id: string; expires_at: string; revoked_at: string | null }
    | undefined;

  if (!tokenRow) {
    throw unauthorized('Refresh token is invalid', 'REFRESH_INVALID');
  }

  if (tokenRow.revoked_at) {
    // Reuse of a revoked token triggers full session family revocation for safety.
    db.prepare(
      `UPDATE refresh_tokens SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL`,
    ).run(tokenRow.user_id);
    throw unauthorized(
      'Refresh token has been revoked. Please sign in again.',
      'REFRESH_REVOKED',
    );
  }

  if (new Date(tokenRow.expires_at).getTime() <= Date.now()) {
    throw unauthorized('Refresh token has expired. Please sign in again.', 'REFRESH_EXPIRED');
  }

  const userRow = db
    .prepare(
      `SELECT u.id, u.organization_id, o.name AS organization_name, o.slug AS organization_slug,
              o.status AS organization_status, u.email, u.full_name, u.password_hash,
              u.role, u.status, u.job_title
       FROM users u
       LEFT JOIN organizations o ON o.id = u.organization_id
       WHERE u.id = ?`,
    )
    .get(tokenRow.user_id) as UserJoinRow | undefined;

  if (!userRow || userRow.status !== 'active') {
    throw unauthorized('Account is no longer active', 'ACCOUNT_INACTIVE');
  }

  if (userRow.organization_id && userRow.organization_status !== 'active') {
    throw forbidden('Organization is suspended', 'ORG_SUSPENDED');
  }

  const user = toAuthUser(userRow);
  const nextRefreshToken = withTransaction(db, () => {
    db.prepare(`UPDATE refresh_tokens SET revoked_at = ? WHERE id = ?`).run(
      new Date().toISOString(),
      tokenRow.id,
    );
    return issueRefreshToken(db, user.id, config);
  });

  const accessToken = signAccessToken(user, config);
  recordAuditLog(db, {
    organizationId: user.organizationId,
    actorId: user.id,
    actorEmail: user.email,
    action: 'SESSION_REFRESHED',
    resourceType: 'session',
    resourceId: user.id,
    requestId,
  });

  return { user, accessToken, refreshToken: nextRefreshToken };
}

export function revokeRefreshToken(
  db: SqliteDb,
  rawRefreshToken: string | undefined,
  actor?: { userId: string; email: string; organizationId: string | null },
  requestId?: string,
): void {
  if (rawRefreshToken) {
    const tokenHash = hashToken(rawRefreshToken);
    db.prepare(
      `UPDATE refresh_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL`,
    ).run(new Date().toISOString(), tokenHash);
  }
  if (actor && requestId) {
    recordAuditLog(db, {
      organizationId: actor.organizationId,
      actorId: actor.userId,
      actorEmail: actor.email,
      action: 'USER_SIGNED_OUT',
      resourceType: 'session',
      resourceId: actor.userId,
      requestId,
    });
  }
}

export function getAuthUserById(db: SqliteDb, userId: string): AuthUser {
  const row = db
    .prepare(
      `SELECT u.id, u.organization_id, o.name AS organization_name, o.slug AS organization_slug,
              o.status AS organization_status, u.email, u.full_name, u.password_hash,
              u.role, u.status, u.job_title
       FROM users u
       LEFT JOIN organizations o ON o.id = u.organization_id
       WHERE u.id = ?`,
    )
    .get(userId) as UserJoinRow | undefined;

  if (!row) {
    throw unauthorized('User not found', 'USER_NOT_FOUND');
  }

  return toAuthUser(row);
}
