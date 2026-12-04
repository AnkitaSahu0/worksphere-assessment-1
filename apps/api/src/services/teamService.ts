import crypto from 'node:crypto';
import type { CreateTeamInput, TeamDto } from '@worksphere/shared';
import { type SqliteDb, withTransaction } from '../db/sqlite';
import {
  deleteTeamById,
  deleteTeamMember,
  findTeamById,
  findTeamRawById,
  findTeamsByOrg,
  insertTeam,
  insertTeamMember,
} from '../repositories/teamRepository';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors';
import { recordActivity } from './activityService';
import { recordAuditLog } from './auditService';

export function listTeams(db: SqliteDb, organizationId: string): TeamDto[] {
  return findTeamsByOrg(db, organizationId);
}

export function getTeamById(db: SqliteDb, organizationId: string, teamId: string): TeamDto {
  const raw = findTeamRawById(db, teamId);
  if (!raw) {
    throw notFound('Team not found', 'TEAM_NOT_FOUND');
  }
  if (raw.organization_id !== organizationId) {
    throw forbidden('Access to teams in another organization is forbidden', 'TENANT_FORBIDDEN');
  }
  const team = findTeamById(db, organizationId, teamId);
  if (!team) {
    throw notFound('Team not found', 'TEAM_NOT_FOUND');
  }
  return team;
}

export function createTeam(
  db: SqliteDb,
  organizationId: string,
  input: CreateTeamInput,
  actor: { userId: string; email: string; fullName: string },
  requestId: string,
): TeamDto {
  const existing = findTeamsByOrg(db, organizationId).find(
    (t) => t.name.toLowerCase() === input.name.trim().toLowerCase(),
  );
  if (existing) {
    throw conflict(`Team '${input.name}' already exists in this organization`, 'TEAM_NAME_EXISTS');
  }

  const leadUserId = input.leadUserId ? input.leadUserId : null;
  if (leadUserId) {
    const lead = db
      .prepare('SELECT id, organization_id FROM users WHERE id = ?')
      .get(leadUserId) as { id: string; organization_id: string | null } | undefined;
    if (!lead) {
      throw badRequest('Selected team lead does not exist', 'INVALID_TEAM_LEAD');
    }
    if (lead.organization_id !== organizationId) {
      throw forbidden('Team lead must belong to your organization', 'TENANT_FORBIDDEN');
    }
  }

  const teamId = `team-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();

  withTransaction(db, () => {
    insertTeam(db, {
      id: teamId,
      organizationId,
      name: input.name.trim(),
      description: input.description,
      leadUserId,
      now,
    });

    if (leadUserId) {
      insertTeamMember(db, teamId, leadUserId, now);
    }

    recordAuditLog(db, {
      organizationId,
      actorId: actor.userId,
      actorEmail: actor.email,
      action: 'TEAM_CREATED',
      resourceType: 'team',
      resourceId: teamId,
      metadata: { name: input.name },
      requestId,
    });

    recordActivity(db, {
      organizationId,
      actorId: actor.userId,
      actorName: actor.fullName,
      entityType: 'team',
      entityId: teamId,
      eventType: 'team.created',
      summary: `Created team ${input.name}`,
    });
  });

  return getTeamById(db, organizationId, teamId);
}

export function addTeamMember(
  db: SqliteDb,
  organizationId: string,
  teamId: string,
  userId: string,
  actor: { userId: string; email: string; fullName: string },
  requestId: string,
): TeamDto {
  const team = getTeamById(db, organizationId, teamId);

  const member = db
    .prepare('SELECT id, organization_id, full_name FROM users WHERE id = ?')
    .get(userId) as
    | { id: string; organization_id: string | null; full_name: string }
    | undefined;
  if (!member) {
    throw badRequest('Selected user does not exist', 'INVALID_MEMBER');
  }
  if (member.organization_id !== organizationId) {
    throw forbidden('Cannot add users from another organization to a team', 'TENANT_FORBIDDEN');
  }

  const now = new Date().toISOString();
  withTransaction(db, () => {
    insertTeamMember(db, teamId, userId, now);
    recordAuditLog(db, {
      organizationId,
      actorId: actor.userId,
      actorEmail: actor.email,
      action: 'TEAM_MEMBER_ADDED',
      resourceType: 'team',
      resourceId: teamId,
      metadata: { addedUserId: userId },
      requestId,
    });
    recordActivity(db, {
      organizationId,
      actorId: actor.userId,
      actorName: actor.fullName,
      entityType: 'team',
      entityId: teamId,
      eventType: 'team.member_added',
      summary: `Added ${member.full_name} to team ${team.name}`,
    });
  });

  return getTeamById(db, organizationId, teamId);
}

export function removeTeamMember(
  db: SqliteDb,
  organizationId: string,
  teamId: string,
  userId: string,
  actor: { userId: string; email: string; fullName: string },
  requestId: string,
): TeamDto {
  const team = getTeamById(db, organizationId, teamId);

  withTransaction(db, () => {
    const changes = deleteTeamMember(db, teamId, userId);
    if (changes === 0) {
      throw notFound('User is not a member of this team', 'TEAM_MEMBER_NOT_FOUND');
    }
    recordAuditLog(db, {
      organizationId,
      actorId: actor.userId,
      actorEmail: actor.email,
      action: 'TEAM_MEMBER_REMOVED',
      resourceType: 'team',
      resourceId: teamId,
      metadata: { removedUserId: userId },
      requestId,
    });
    recordActivity(db, {
      organizationId,
      actorId: actor.userId,
      actorName: actor.fullName,
      entityType: 'team',
      entityId: teamId,
      eventType: 'team.member_removed',
      summary: `Removed a member from team ${team.name}`,
    });
  });

  return getTeamById(db, organizationId, teamId);
}

export function deleteTeam(
  db: SqliteDb,
  organizationId: string,
  teamId: string,
  actor: { userId: string; email: string; fullName: string },
  requestId: string,
): void {
  const team = getTeamById(db, organizationId, teamId);
  withTransaction(db, () => {
    deleteTeamById(db, teamId, organizationId);
    recordAuditLog(db, {
      organizationId,
      actorId: actor.userId,
      actorEmail: actor.email,
      action: 'TEAM_DELETED',
      resourceType: 'team',
      resourceId: teamId,
      metadata: { name: team.name },
      requestId,
    });
    recordActivity(db, {
      organizationId,
      actorId: actor.userId,
      actorName: actor.fullName,
      entityType: 'team',
      entityId: teamId,
      eventType: 'team.deleted',
      summary: `Deleted team ${team.name}`,
    });
  });
}
