import crypto from 'node:crypto';
import jwt, { type SignOptions } from 'jsonwebtoken';
import type {
  AcceptInvitationInput,
  AuthSessionDto,
  AuthUser,
  ChangePasswordInput,
  RegisterOrganizationInput,
  UserRole,
} from '@worksphere/shared';
import type { AppConfig } from '../config/env';
import { hashPassword, hashToken, verifyPassword } from '../db/password';
import { type SqliteDb, withTransaction } from '../db/sqlite';
import type { JwtAccessPayload } from '../middleware/auth';
import { conflict, forbidden, notFound, tooManyRequests, unauthorized } from '../utils/errors';
import { recordAuditLog } from './auditService';

const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;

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
  token_version: number;
}

export interface SessionClientMeta {
  userAgent?: string;
  ipAddress?: string;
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

function signAccessToken(user: AuthUser, tokenVersion: number, config: AppConfig): string {
  const options: SignOptions = {
    expiresIn: config.jwtAccessTtl as SignOptions['expiresIn'],
  };
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
      organizationId: user.organizationId,
      jti: crypto.randomUUID(),
      tv: tokenVersion,
      type: 'access',
    },
    config.jwtAccessSecret,
    options,
  );
}

function issueRefreshToken(
  db: SqliteDb,
  userId: string,
  config: AppConfig,
  options?: { familyId?: string; meta?: SessionClientMeta },
): string {
  const rawToken = crypto.randomBytes(48).toString('base64url');
  const tokenHash = hashToken(rawToken);
  const familyId = options?.familyId ?? crypto.randomUUID();
  const expiresAt = new Date(
    Date.now() + config.jwtRefreshTtlDays * 24 * 60 * 60 * 1000,
  ).toISOString();

  db.prepare(
    `INSERT INTO refresh_tokens (id, user_id, token_hash, family_id, user_agent, ip_address, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    crypto.randomUUID(),
    userId,
    tokenHash,
    familyId,
    (options?.meta?.userAgent ?? '').slice(0, 255),
    (options?.meta?.ipAddress ?? '').slice(0, 64),
    expiresAt,
  );

  return rawToken;
}

function checkLoginRateLimit(db: SqliteDb, normalizedEmail: string): void {
  const row = db
    .prepare('SELECT failed_count, locked_until FROM login_attempts WHERE email = ?')
    .get(normalizedEmail) as { failed_count: number; locked_until: string | null } | undefined;

  if (!row || !row.locked_until) return;
  const lockedUntilMs = new Date(row.locked_until).getTime();
  if (lockedUntilMs > Date.now()) {
    throw tooManyRequests(
      'Too many failed sign-in attempts. Please wait 15 minutes before trying again.',
      'LOGIN_RATE_LIMITED',
    );
  }
}

function recordFailedLoginAttempt(db: SqliteDb, normalizedEmail: string): void {
  const row = db
    .prepare('SELECT failed_count, locked_until FROM login_attempts WHERE email = ?')
    .get(normalizedEmail) as { failed_count: number; locked_until: string | null } | undefined;

  const isExpiredLock =
    row?.locked_until && new Date(row.locked_until).getTime() <= Date.now();
  const nextCount = isExpiredLock ? 1 : (row?.failed_count ?? 0) + 1;
  const lockedUntil =
    nextCount >= MAX_FAILED_LOGIN_ATTEMPTS
      ? new Date(Date.now() + LOGIN_LOCKOUT_MS).toISOString()
      : null;

  db.prepare(
    `INSERT INTO login_attempts (email, failed_count, locked_until, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET
       failed_count = excluded.failed_count,
       locked_until = excluded.locked_until,
       updated_at = excluded.updated_at`,
  ).run(normalizedEmail, nextCount, lockedUntil, new Date().toISOString());
}

function clearLoginAttempts(db: SqliteDb, normalizedEmail: string): void {
  db.prepare('DELETE FROM login_attempts WHERE email = ?').run(normalizedEmail);
}

const USER_SELECT = `
  SELECT u.id, u.organization_id, o.name AS organization_name, o.slug AS organization_slug,
         o.status AS organization_status, u.email, u.full_name, u.password_hash,
         u.role, u.status, u.job_title, u.token_version
  FROM users u
  LEFT JOIN organizations o ON o.id = u.organization_id
`;

export function loginWithCredentials(
  db: SqliteDb,
  config: AppConfig,
  input: { email: string; password: string; requestId: string; meta?: SessionClientMeta },
): { user: AuthUser; accessToken: string; refreshToken: string } {
  const normalizedEmail = input.email.trim().toLowerCase();
  checkLoginRateLimit(db, normalizedEmail);

  const row = db
    .prepare(`${USER_SELECT} WHERE lower(u.email) = ?`)
    .get(normalizedEmail) as UserJoinRow | undefined;

  if (!row || !verifyPassword(input.password, row.password_hash)) {
    recordFailedLoginAttempt(db, normalizedEmail);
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

  clearLoginAttempts(db, normalizedEmail);

  const user = toAuthUser(row);
  const accessToken = signAccessToken(user, row.token_version, config);
  const refreshToken = issueRefreshToken(db, user.id, config, { meta: input.meta });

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
  meta?: SessionClientMeta,
): { user: AuthUser; accessToken: string; refreshToken: string } {
  if (!rawRefreshToken) {
    throw unauthorized('Refresh token is missing', 'REFRESH_MISSING');
  }

  const tokenHash = hashToken(rawRefreshToken);
  const tokenRow = db
    .prepare(
      'SELECT id, user_id, family_id, expires_at, revoked_at FROM refresh_tokens WHERE token_hash = ?',
    )
    .get(tokenHash) as
    | {
        id: string;
        user_id: string;
        family_id: string | null;
        expires_at: string;
        revoked_at: string | null;
      }
    | undefined;

  if (!tokenRow) {
    throw unauthorized('Refresh token is invalid', 'REFRESH_INVALID');
  }

  if (tokenRow.revoked_at) {
    // Reuse of an already-rotated token revokes the entire token family + user sessions for safety.
    const now = new Date().toISOString();
    if (tokenRow.family_id) {
      db.prepare(
        'UPDATE refresh_tokens SET revoked_at = ? WHERE family_id = ? AND revoked_at IS NULL',
      ).run(now, tokenRow.family_id);
    } else {
      db.prepare(
        'UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL',
      ).run(now, tokenRow.user_id);
    }
    throw unauthorized('Refresh token has been revoked. Please sign in again.', 'REFRESH_REVOKED');
  }

  if (new Date(tokenRow.expires_at).getTime() <= Date.now()) {
    throw unauthorized('Refresh token has expired. Please sign in again.', 'REFRESH_EXPIRED');
  }

  const userRow = db
    .prepare(`${USER_SELECT} WHERE u.id = ?`)
    .get(tokenRow.user_id) as UserJoinRow | undefined;

  if (!userRow || userRow.status !== 'active') {
    throw unauthorized('Account is no longer active', 'ACCOUNT_INACTIVE');
  }

  if (userRow.organization_id && userRow.organization_status !== 'active') {
    throw forbidden('Organization is suspended', 'ORG_SUSPENDED');
  }

  const user = toAuthUser(userRow);
  const familyId = tokenRow.family_id ?? crypto.randomUUID();
  const nextRefreshToken = withTransaction(db, () => {
    const now = new Date().toISOString();
    const res = db
      .prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL')
      .run(now, tokenRow.id);

    if (Number(res.changes) === 0) {
      // Lost concurrent rotation race -> treat as token reuse and revoke family
      db.prepare(
        'UPDATE refresh_tokens SET revoked_at = ? WHERE family_id = ? AND revoked_at IS NULL',
      ).run(now, familyId);
      throw unauthorized(
        'Refresh token has already been rotated. Please sign in again.',
        'REFRESH_REVOKED',
      );
    }

    return issueRefreshToken(db, user.id, config, { familyId, meta });
  });

  const accessToken = signAccessToken(user, userRow.token_version, config);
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

export function revokeSessionTokens(
  db: SqliteDb,
  config: AppConfig,
  params: {
    rawRefreshToken?: string;
    rawAccessToken?: string | null;
    actor?: { userId: string; email: string; organizationId: string | null };
    requestId?: string;
  },
): void {
  const now = new Date().toISOString();

  if (params.rawRefreshToken) {
    const tokenHash = hashToken(params.rawRefreshToken);
    db.prepare(
      'UPDATE refresh_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL',
    ).run(now, tokenHash);
  }

  let actor = params.actor;
  if (params.rawAccessToken) {
    try {
      const payload = jwt.verify(params.rawAccessToken, config.jwtAccessSecret) as JwtAccessPayload;
      if (payload.jti && payload.sub) {
        const expIso = payload.exp
          ? new Date(payload.exp * 1000).toISOString()
          : new Date(Date.now() + 15 * 60 * 1000).toISOString();
        db.prepare(
          `INSERT OR IGNORE INTO revoked_access_tokens (jti, user_id, expires_at, revoked_at)
           VALUES (?, ?, ?, ?)`,
        ).run(payload.jti, payload.sub, expIso, now);
      }
      if (!actor && payload.sub) {
        actor = {
          userId: payload.sub,
          email: payload.email,
          organizationId: payload.organizationId,
        };
      }
    } catch {
      // Ignore already-expired or malformed access tokens on logout
    }
  }

  if (actor && params.requestId) {
    recordAuditLog(db, {
      organizationId: actor.organizationId,
      actorId: actor.userId,
      actorEmail: actor.email,
      action: 'USER_SIGNED_OUT',
      resourceType: 'session',
      resourceId: actor.userId,
      requestId: params.requestId,
    });
  }
}

export function revokeAllUserSessions(
  db: SqliteDb,
  actor: { userId: string; email: string; organizationId: string | null },
  requestId: string,
): void {
  const now = new Date().toISOString();
  withTransaction(db, () => {
    db.prepare('UPDATE users SET token_version = token_version + 1, updated_at = ? WHERE id = ?').run(
      now,
      actor.userId,
    );
    db.prepare(
      'UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL',
    ).run(now, actor.userId);

    recordAuditLog(db, {
      organizationId: actor.organizationId,
      actorId: actor.userId,
      actorEmail: actor.email,
      action: 'SESSIONS_REVOKED_ALL',
      resourceType: 'session',
      resourceId: actor.userId,
      requestId,
    });
  });
}

export function listUserSessions(
  db: SqliteDb,
  userId: string,
  currentRefreshToken?: string,
): AuthSessionDto[] {
  const currentHash = currentRefreshToken ? hashToken(currentRefreshToken) : null;
  const rows = db
    .prepare(
      `SELECT id, token_hash, family_id, user_agent, ip_address, created_at, expires_at, revoked_at
       FROM refresh_tokens
       WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?
       ORDER BY created_at DESC`,
    )
    .all(userId, new Date().toISOString()) as unknown as {
    id: string;
    token_hash: string;
    family_id: string | null;
    user_agent: string;
    ip_address: string;
    created_at: string;
    expires_at: string;
    revoked_at: string | null;
  }[];

  return rows.map((row) => ({
    id: row.id,
    familyId: row.family_id ?? row.id,
    userAgent: row.user_agent || 'Web Client',
    ipAddress: row.ip_address || 'unknown',
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    isCurrent: Boolean(currentHash && row.token_hash === currentHash),
  }));
}

export function revokeSingleSession(
  db: SqliteDb,
  userId: string,
  sessionId: string,
  actor: { email: string; organizationId: string | null },
  requestId: string,
): void {
  const row = db
    .prepare('SELECT id, user_id, revoked_at FROM refresh_tokens WHERE id = ?')
    .get(sessionId) as { id: string; user_id: string; revoked_at: string | null } | undefined;

  if (!row) {
    throw notFound('Session not found', 'SESSION_NOT_FOUND');
  }
  if (row.user_id !== userId) {
    throw forbidden('Cannot revoke another user session', 'SESSION_FORBIDDEN');
  }

  db.prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(
    new Date().toISOString(),
    sessionId,
  );

  recordAuditLog(db, {
    organizationId: actor.organizationId,
    actorId: userId,
    actorEmail: actor.email,
    action: 'SESSION_REVOKED',
    resourceType: 'session',
    resourceId: sessionId,
    requestId,
  });
}

export function changeUserPassword(
  db: SqliteDb,
  config: AppConfig,
  userId: string,
  input: ChangePasswordInput,
  requestId: string,
  meta?: SessionClientMeta,
): { user: AuthUser; accessToken: string; refreshToken: string } {
  const row = db.prepare(`${USER_SELECT} WHERE u.id = ?`).get(userId) as UserJoinRow | undefined;
  if (!row) {
    throw unauthorized('User not found', 'USER_NOT_FOUND');
  }

  if (!verifyPassword(input.currentPassword, row.password_hash)) {
    throw unauthorized('Current password is incorrect', 'INVALID_CURRENT_PASSWORD');
  }

  const nextHash = hashPassword(input.newPassword);
  const now = new Date().toISOString();
  const nextVersion = row.token_version + 1;

  const refreshToken = withTransaction(db, () => {
    db.prepare(
      'UPDATE users SET password_hash = ?, token_version = ?, updated_at = ? WHERE id = ?',
    ).run(nextHash, nextVersion, now, userId);

    db.prepare(
      'UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL',
    ).run(now, userId);

    recordAuditLog(db, {
      organizationId: row.organization_id,
      actorId: userId,
      actorEmail: row.email,
      action: 'PASSWORD_CHANGED',
      resourceType: 'user',
      resourceId: userId,
      requestId,
    });

    return issueRefreshToken(db, userId, config, { meta });
  });

  const user = toAuthUser(row);
  const accessToken = signAccessToken(user, nextVersion, config);
  return { user, accessToken, refreshToken };
}

export function getAuthUserById(db: SqliteDb, userId: string): AuthUser {
  const row = db
    .prepare(`${USER_SELECT} WHERE u.id = ?`)
    .get(userId) as UserJoinRow | undefined;

  if (!row) {
    throw unauthorized('User not found', 'USER_NOT_FOUND');
  }

  return toAuthUser(row);
}

export function registerOrganizationAndOwner(
  db: SqliteDb,
  config: AppConfig,
  input: RegisterOrganizationInput,
  requestId: string,
  meta?: SessionClientMeta,
): { user: AuthUser; accessToken: string; refreshToken: string } {
  const slug = input.slug.trim().toLowerCase();
  const email = input.email.trim().toLowerCase();

  const existingSlug = db
    .prepare('SELECT id FROM organizations WHERE lower(slug) = ?')
    .get(slug);
  if (existingSlug) {
    throw conflict(`Workspace URL '${slug}' is already taken`, 'ORG_SLUG_EXISTS');
  }

  const existingEmail = db
    .prepare('SELECT id FROM users WHERE lower(email) = ?')
    .get(email);
  if (existingEmail) {
    throw conflict('An account with this work email already exists', 'USER_EMAIL_EXISTS');
  }

  const orgId = `org-${crypto.randomUUID().slice(0, 8)}`;
  const ownerId = `usr-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  const passwordHash = hashPassword(input.password);

  withTransaction(db, () => {
    db.prepare(
      'INSERT INTO organizations (id, name, slug, plan, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(orgId, input.organizationName.trim(), slug, input.plan, 'active', now, now);

    db.prepare(
      `INSERT INTO users (id, organization_id, email, full_name, password_hash, role, status, job_title, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'organization_owner', 'active', 'Organization Owner', ?, ?)`,
    ).run(ownerId, orgId, email, input.fullName.trim(), passwordHash, now, now);

    db.prepare(
      `INSERT INTO memberships (id, organization_id, user_id, role, status, invited_by, joined_at)
       VALUES (?, ?, ?, 'organization_owner', 'active', NULL, ?)`,
    ).run(`mem-${crypto.randomUUID().slice(0, 8)}`, orgId, ownerId, now);

    recordAuditLog(db, {
      organizationId: orgId,
      actorId: ownerId,
      actorEmail: email,
      action: 'ORGANIZATION_REGISTERED',
      resourceType: 'organization',
      resourceId: orgId,
      metadata: { slug, plan: input.plan },
      requestId,
    });
  });

  const user = getAuthUserById(db, ownerId);
  const accessToken = signAccessToken(user, 1, config);
  const refreshToken = issueRefreshToken(db, user.id, config, { meta });
  return { user, accessToken, refreshToken };
}

export function acceptOrganizationInvitation(
  db: SqliteDb,
  config: AppConfig,
  input: AcceptInvitationInput,
  requestId: string,
  meta?: SessionClientMeta,
): { user: AuthUser; accessToken: string; refreshToken: string } {
  const email = input.email.trim().toLowerCase();
  const invitation = db
    .prepare(
      `SELECT i.id, i.organization_id, i.email, i.full_name, i.role, i.status, i.expires_at,
              o.status AS org_status
       FROM invitations i
       JOIN organizations o ON o.id = i.organization_id
       WHERE i.id = ? AND lower(i.email) = ?`,
    )
    .get(input.invitationId.trim(), email) as
    | {
        id: string;
        organization_id: string;
        email: string;
        full_name: string;
        role: UserRole;
        status: string;
        expires_at: string;
        org_status: string;
      }
    | undefined;

  if (!invitation) {
    throw notFound('No matching invitation was found for this email', 'INVITATION_NOT_FOUND');
  }
  if (invitation.status !== 'pending') {
    throw conflict(
      `This invitation has already been ${invitation.status}`,
      'INVITATION_NOT_PENDING',
    );
  }
  if (new Date(invitation.expires_at).getTime() <= Date.now()) {
    throw conflict('This invitation has expired. Request a new invitation.', 'INVITATION_EXPIRED');
  }
  if (invitation.org_status !== 'active') {
    throw forbidden('This organization is currently suspended', 'ORG_SUSPENDED');
  }

  const existingUser = db
    .prepare('SELECT id FROM users WHERE lower(email) = ?')
    .get(email);
  if (existingUser) {
    throw conflict('An account with this email already exists', 'USER_EMAIL_EXISTS');
  }

  const userId = `usr-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  const passwordHash = hashPassword(input.password);

  withTransaction(db, () => {
    db.prepare(
      `INSERT INTO users (id, organization_id, email, full_name, password_hash, role, status, job_title, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'active', '', ?, ?)`,
    ).run(userId, invitation.organization_id, email, invitation.full_name, passwordHash, invitation.role, now, now);

    db.prepare(
      `INSERT INTO memberships (id, organization_id, user_id, role, status, invited_by, joined_at)
       VALUES (?, ?, ?, ?, 'active', NULL, ?)`,
    ).run(`mem-${crypto.randomUUID().slice(0, 8)}`, invitation.organization_id, userId, invitation.role, now);

    db.prepare(`UPDATE invitations SET status = 'accepted' WHERE id = ?`).run(invitation.id);

    recordAuditLog(db, {
      organizationId: invitation.organization_id,
      actorId: userId,
      actorEmail: email,
      action: 'INVITATION_ACCEPTED',
      resourceType: 'invitation',
      resourceId: invitation.id,
      metadata: { role: invitation.role },
      requestId,
    });
  });

  const user = getAuthUserById(db, userId);
  const accessToken = signAccessToken(user, 1, config);
  const refreshToken = issueRefreshToken(db, user.id, config, { meta });
  return { user, accessToken, refreshToken };
}
