import crypto from 'node:crypto';
import type {
  CreateInvitationInput,
  CreateOrganizationInput,
  InvitationDto,
  MemberDto,
  OrganizationDto,
  OrganizationPlan,
  OrganizationStatus,
  UpdateOrganizationStatusInput,
  UserRole,
} from '@worksphere/shared';
import { hashPassword } from '../db/password';
import { type SqliteDb, withTransaction } from '../db/sqlite';
import { conflict, forbidden, notFound } from '../utils/errors';
import { recordAuditLog } from './auditService';

interface OrgRow {
  id: string;
  name: string;
  slug: string;
  plan: OrganizationPlan;
  status: OrganizationStatus;
  member_count: number;
  project_count: number;
  created_at: string;
}

export function listOrganizations(db: SqliteDb): OrganizationDto[] {
  const rows = db
    .prepare(
      `SELECT o.id, o.name, o.slug, o.plan, o.status, o.created_at,
              (SELECT COUNT(*) FROM users u WHERE u.organization_id = o.id) AS member_count,
              (SELECT COUNT(*) FROM projects p WHERE p.organization_id = o.id) AS project_count
       FROM organizations o
       ORDER BY o.created_at DESC`,
    )
    .all() as unknown as OrgRow[];

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    plan: row.plan,
    status: row.status,
    memberCount: row.member_count,
    projectCount: row.project_count,
    createdAt: row.created_at,
  }));
}

export function createOrganizationWithOwner(
  db: SqliteDb,
  input: CreateOrganizationInput,
  actor: { userId: string; email: string },
  requestId: string,
): OrganizationDto {
  const existingSlug = db
    .prepare('SELECT id FROM organizations WHERE lower(slug) = ?')
    .get(input.slug.toLowerCase());
  if (existingSlug) {
    throw conflict(`Organization slug '${input.slug}' is already in use`, 'ORG_SLUG_EXISTS');
  }

  const existingEmail = db
    .prepare('SELECT id FROM users WHERE lower(email) = ?')
    .get(input.ownerEmail.toLowerCase());
  if (existingEmail) {
    throw conflict(`User email '${input.ownerEmail}' already exists`, 'USER_EMAIL_EXISTS');
  }

  const orgId = `org-${crypto.randomUUID().slice(0, 8)}`;
  const ownerId = `usr-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  const initialPasswordHash = hashPassword('WorkSphere!2026');

  withTransaction(db, () => {
    db.prepare(
      'INSERT INTO organizations (id, name, slug, plan, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(orgId, input.name, input.slug, input.plan, 'active', now, now);

    db.prepare(
      `INSERT INTO users (id, organization_id, email, full_name, password_hash, role, status, job_title, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'organization_owner', 'active', 'Organization Owner', ?, ?)`,
    ).run(
      ownerId,
      orgId,
      input.ownerEmail.toLowerCase(),
      input.ownerName,
      initialPasswordHash,
      now,
      now,
    );

    db.prepare(
      `INSERT INTO memberships (id, organization_id, user_id, role, status, invited_by, joined_at)
       VALUES (?, ?, ?, 'organization_owner', 'active', ?, ?)`,
    ).run(`mem-${crypto.randomUUID().slice(0, 8)}`, orgId, ownerId, actor.userId, now);

    recordAuditLog(db, {
      organizationId: orgId,
      actorId: actor.userId,
      actorEmail: actor.email,
      action: 'ORGANIZATION_PROVISIONED',
      resourceType: 'organization',
      resourceId: orgId,
      metadata: { slug: input.slug, plan: input.plan, ownerEmail: input.ownerEmail.toLowerCase() },
      requestId,
    });
  });

  return {
    id: orgId,
    name: input.name,
    slug: input.slug,
    plan: input.plan,
    status: 'active',
    memberCount: 1,
    projectCount: 0,
    createdAt: now,
  };
}

export function updateOrganizationStatus(
  db: SqliteDb,
  orgId: string,
  input: UpdateOrganizationStatusInput,
  actor: { userId: string; email: string },
  requestId: string,
): OrganizationDto {
  const existing = db.prepare('SELECT id FROM organizations WHERE id = ?').get(orgId);
  if (!existing) {
    throw notFound('Organization not found', 'ORG_NOT_FOUND');
  }

  const now = new Date().toISOString();
  withTransaction(db, () => {
    db.prepare('UPDATE organizations SET status = ?, updated_at = ? WHERE id = ?').run(
      input.status,
      now,
      orgId,
    );
    recordAuditLog(db, {
      organizationId: orgId,
      actorId: actor.userId,
      actorEmail: actor.email,
      action: input.status === 'suspended' ? 'ORGANIZATION_SUSPENDED' : 'ORGANIZATION_ACTIVATED',
      resourceType: 'organization',
      resourceId: orgId,
      metadata: { status: input.status },
      requestId,
    });
  });

  const updated = listOrganizations(db).find((org) => org.id === orgId);
  if (!updated) throw notFound('Organization not found');
  return updated;
}

export function listOrganizationMembers(db: SqliteDb, organizationId: string): MemberDto[] {
  const rows = db
    .prepare(
      `SELECT id, organization_id, email, full_name, role, status, job_title, created_at
       FROM users
       WHERE organization_id = ?
       ORDER BY created_at ASC`,
    )
    .all(organizationId) as unknown as {
    id: string;
    organization_id: string;
    email: string;
    full_name: string;
    role: UserRole;
    status: 'active' | 'inactive';
    job_title: string;
    created_at: string;
  }[];

  return rows.map((row) => ({
    id: row.id,
    organizationId: row.organization_id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    status: row.status,
    jobTitle: row.job_title,
    createdAt: row.created_at,
  }));
}

export function updateMemberRole(
  db: SqliteDb,
  organizationId: string,
  targetUserId: string,
  newRole: Exclude<UserRole, 'platform_admin'>,
  actor: { userId: string; email: string },
  requestId: string,
): MemberDto {
  const target = db
    .prepare(
      'SELECT id, organization_id, email, full_name, role, status, job_title, created_at FROM users WHERE id = ?',
    )
    .get(targetUserId) as
    | {
        id: string;
        organization_id: string | null;
        email: string;
        full_name: string;
        role: UserRole;
        status: 'active' | 'inactive';
        job_title: string;
        created_at: string;
      }
    | undefined;

  if (!target) {
    throw notFound('Member not found', 'MEMBER_NOT_FOUND');
  }
  if (target.organization_id !== organizationId) {
    throw forbidden('Cannot manage users outside your organization', 'TENANT_FORBIDDEN');
  }

  const now = new Date().toISOString();
  withTransaction(db, () => {
    db.prepare('UPDATE users SET role = ?, updated_at = ? WHERE id = ?').run(
      newRole,
      now,
      targetUserId,
    );
    db.prepare('UPDATE memberships SET role = ? WHERE organization_id = ? AND user_id = ?').run(
      newRole,
      organizationId,
      targetUserId,
    );
  });

  recordAuditLog(db, {
    organizationId,
    actorId: actor.userId,
    actorEmail: actor.email,
    action: 'MEMBER_ROLE_UPDATED',
    resourceType: 'user',
    resourceId: targetUserId,
    metadata: { previousRole: target.role, newRole },
    requestId,
  });

  return {
    id: target.id,
    organizationId,
    email: target.email,
    fullName: target.full_name,
    role: newRole,
    status: target.status,
    jobTitle: target.job_title,
    createdAt: target.created_at,
  };
}

export function listInvitations(db: SqliteDb, organizationId: string): InvitationDto[] {
  const rows = db
    .prepare(
      `SELECT i.id, i.organization_id, i.email, i.full_name, i.role, u.full_name AS invited_by_name,
              i.status, i.expires_at, i.created_at
       FROM invitations i
       JOIN users u ON u.id = i.invited_by
       WHERE i.organization_id = ?
       ORDER BY i.created_at DESC`,
    )
    .all(organizationId) as unknown as {
    id: string;
    organization_id: string;
    email: string;
    full_name: string;
    role: UserRole;
    invited_by_name: string;
    status: 'pending' | 'accepted' | 'revoked';
    expires_at: string;
    created_at: string;
  }[];

  return rows.map((row) => ({
    id: row.id,
    organizationId: row.organization_id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    invitedByName: row.invited_by_name,
    status: row.status,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  }));
}

export function createInvitation(
  db: SqliteDb,
  organizationId: string,
  input: CreateInvitationInput,
  actor: { userId: string; email: string; fullName: string },
  requestId: string,
): InvitationDto {
  const normalizedEmail = input.email.toLowerCase();

  const existingMember = db
    .prepare('SELECT id FROM users WHERE organization_id = ? AND lower(email) = ?')
    .get(organizationId, normalizedEmail);
  if (existingMember) {
    throw conflict('This email already belongs to a member in your organization', 'ALREADY_MEMBER');
  }

  const existingPending = db
    .prepare(
      `SELECT id FROM invitations WHERE organization_id = ? AND lower(email) = ? AND status = 'pending'`,
    )
    .get(organizationId, normalizedEmail);
  if (existingPending) {
    throw conflict('A pending invitation already exists for this email', 'INVITATION_EXISTS');
  }

  const id = `inv-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  withTransaction(db, () => {
    db.prepare(
      `INSERT INTO invitations (id, organization_id, email, full_name, role, invited_by, status, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
    ).run(id, organizationId, normalizedEmail, input.fullName, input.role, actor.userId, expiresAt, now);

    recordAuditLog(db, {
      organizationId,
      actorId: actor.userId,
      actorEmail: actor.email,
      action: 'INVITATION_CREATED',
      resourceType: 'invitation',
      resourceId: id,
      metadata: { email: normalizedEmail, role: input.role },
      requestId,
    });
  });

  return {
    id,
    organizationId,
    email: normalizedEmail,
    fullName: input.fullName,
    role: input.role,
    invitedByName: actor.fullName,
    status: 'pending',
    expiresAt,
    createdAt: now,
  };
}

export function revokeInvitation(
  db: SqliteDb,
  organizationId: string,
  invitationId: string,
  actor: { userId: string; email: string },
  requestId: string,
): void {
  const row = db
    .prepare('SELECT id, organization_id, status FROM invitations WHERE id = ?')
    .get(invitationId) as { id: string; organization_id: string; status: string } | undefined;

  if (!row) {
    throw notFound('Invitation not found', 'INVITATION_NOT_FOUND');
  }
  if (row.organization_id !== organizationId) {
    throw forbidden('Cannot revoke an invitation from another organization', 'TENANT_FORBIDDEN');
  }
  if (row.status !== 'pending') {
    throw conflict('Only pending invitations can be revoked', 'INVITATION_NOT_PENDING');
  }

  withTransaction(db, () => {
    db.prepare(`UPDATE invitations SET status = 'revoked' WHERE id = ?`).run(invitationId);
    recordAuditLog(db, {
      organizationId,
      actorId: actor.userId,
      actorEmail: actor.email,
      action: 'INVITATION_REVOKED',
      resourceType: 'invitation',
      resourceId: invitationId,
      requestId,
    });
  });
}
