import crypto from 'node:crypto';
import type {
  CreateMilestoneInput,
  MilestoneDto,
  UpdateMilestoneInput,
} from '@worksphere/shared';
import { type SqliteDb, withTransaction } from '../db/sqlite';
import {
  deleteMilestoneRow,
  findMilestoneRowById,
  findMilestonesByOrg,
  insertMilestone,
  updateMilestoneRow,
} from '../repositories/milestoneRepository';
import { forbidden, notFound } from '../utils/errors';
import { recordActivity } from './activityService';
import { recordAuditLog } from './auditService';
import { getProjectById } from './projectService';

export function listMilestones(
  db: SqliteDb,
  organizationId: string,
  projectId?: string,
): MilestoneDto[] {
  if (projectId) {
    getProjectById(db, organizationId, projectId);
  }
  return findMilestonesByOrg(db, organizationId, projectId);
}

export function getMilestoneById(
  db: SqliteDb,
  organizationId: string,
  milestoneId: string,
): MilestoneDto {
  const milestone = findMilestoneRowById(db, milestoneId);
  if (!milestone) {
    throw notFound('Milestone not found', 'MILESTONE_NOT_FOUND');
  }
  if (milestone.organizationId !== organizationId) {
    throw forbidden('Access to milestones in another organization is forbidden', 'TENANT_FORBIDDEN');
  }
  return milestone;
}

export function createMilestone(
  db: SqliteDb,
  organizationId: string,
  projectId: string,
  input: CreateMilestoneInput,
  actor: { userId: string; email: string; fullName: string },
  requestId: string,
): MilestoneDto {
  const project = getProjectById(db, organizationId, projectId);
  const milestoneId = `ms-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();

  withTransaction(db, () => {
    insertMilestone(db, {
      id: milestoneId,
      organizationId,
      projectId: project.id,
      title: input.title,
      description: input.description,
      dueDate: input.dueDate,
      status: input.status,
      now,
    });

    recordAuditLog(db, {
      organizationId,
      actorId: actor.userId,
      actorEmail: actor.email,
      action: 'MILESTONE_CREATED',
      resourceType: 'milestone',
      resourceId: milestoneId,
      metadata: { projectId: project.id, title: input.title },
      requestId,
    });

    recordActivity(db, {
      organizationId,
      actorId: actor.userId,
      actorName: actor.fullName,
      entityType: 'milestone',
      entityId: milestoneId,
      eventType: 'milestone.created',
      summary: `Added milestone "${input.title}" to ${project.projectKey}`,
    });
  });

  return getMilestoneById(db, organizationId, milestoneId);
}

export function updateMilestone(
  db: SqliteDb,
  organizationId: string,
  milestoneId: string,
  input: UpdateMilestoneInput,
  actor: { userId: string; email: string; fullName: string },
  requestId: string,
): MilestoneDto {
  const current = getMilestoneById(db, organizationId, milestoneId);
  const now = new Date().toISOString();

  withTransaction(db, () => {
    updateMilestoneRow(db, {
      id: milestoneId,
      organizationId,
      title: input.title ?? current.title,
      description: input.description ?? current.description,
      dueDate: input.dueDate ?? current.dueDate,
      status: input.status ?? current.status,
      now,
    });

    recordAuditLog(db, {
      organizationId,
      actorId: actor.userId,
      actorEmail: actor.email,
      action: 'MILESTONE_UPDATED',
      resourceType: 'milestone',
      resourceId: milestoneId,
      metadata: { updatedFields: Object.keys(input), status: input.status ?? current.status },
      requestId,
    });

    recordActivity(db, {
      organizationId,
      actorId: actor.userId,
      actorName: actor.fullName,
      entityType: 'milestone',
      entityId: milestoneId,
      eventType: input.status === 'completed' ? 'milestone.completed' : 'milestone.updated',
      summary: `Updated milestone "${input.title ?? current.title}" (${input.status ?? current.status})`,
    });
  });

  return getMilestoneById(db, organizationId, milestoneId);
}

export function deleteMilestone(
  db: SqliteDb,
  organizationId: string,
  milestoneId: string,
  actor: { userId: string; email: string; fullName: string },
  requestId: string,
): void {
  const current = getMilestoneById(db, organizationId, milestoneId);
  withTransaction(db, () => {
    deleteMilestoneRow(db, milestoneId, organizationId);
    recordAuditLog(db, {
      organizationId,
      actorId: actor.userId,
      actorEmail: actor.email,
      action: 'MILESTONE_DELETED',
      resourceType: 'milestone',
      resourceId: milestoneId,
      metadata: { title: current.title },
      requestId,
    });
    recordActivity(db, {
      organizationId,
      actorId: actor.userId,
      actorName: actor.fullName,
      entityType: 'milestone',
      entityId: milestoneId,
      eventType: 'milestone.deleted',
      summary: `Removed milestone "${current.title}"`,
    });
  });
}
