import crypto from 'node:crypto';
import jwt, { type SignOptions } from 'jsonwebtoken';
import type {
  AcceptInvitationInput,
  AuthUser,
  RegisterOrganizationInput,
  UserRole,
} from '@worksphere/shared';
import type { AppConfig } from '../config/env';
import { hashPassword, hashToken, verifyPassword } from '../db/password';
import { type SqliteDb, withTransaction } from '../db/sqlite';
import { conflict, forbidden, notFound, unauthorized } from '../utils/errors';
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

export function registerOrganizationAndOwner(
  db: SqliteDb,
  config: AppConfig,
  input: RegisterOrganizationInput,
  requestId: string,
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
  const accessToken = signAccessToken(user, config);
  const refreshToken = issueRefreshToken(db, user.id, config);
  return { user, accessToken, refreshToken };
}

export function acceptOrganizationInvitation(
  db: SqliteDb,
  config: AppConfig,
  input: AcceptInvitationInput,
  requestId: string,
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
  const accessToken = signAccessToken(user, config);
  const refreshToken = issueRefreshToken(db, user.id, config);
  return { user, accessToken, refreshToken };
}
