import crypto from 'node:crypto';
import type { AttachmentDto, CreateAttachmentInput, UserRole } from '@worksphere/shared';
import { type SqliteDb, withTransaction } from '../db/sqlite';
import {
  deleteAttachmentRow,
  findAttachmentById,
  findAttachmentsByTask,
  insertAttachment,
} from '../repositories/attachmentRepository';
import { conflict, forbidden, notFound } from '../utils/errors';
import { recordActivity } from './activityService';
import { recordAuditLog } from './auditService';
import { getTaskById } from './taskService';

export function listTaskAttachments(
  db: SqliteDb,
  organizationId: string,
  taskId: string,
): AttachmentDto[] {
  getTaskById(db, organizationId, taskId);
  return findAttachmentsByTask(db, organizationId, taskId);
}

export function createTaskAttachment(
  db: SqliteDb,
  organizationId: string,
  taskId: string,
  input: CreateAttachmentInput,
  actor: { userId: string; email: string; fullName: string },
  requestId: string,
): AttachmentDto {
  const task = getTaskById(db, organizationId, taskId);
  const existing = findAttachmentsByTask(db, organizationId, taskId).find(
    (a) => a.checksumSha256 === input.checksumSha256.toLowerCase(),
  );
  if (existing) {
    throw conflict(
      'An identical file (matching SHA-256 checksum) is already attached to this task',
      'DUPLICATE_ATTACHMENT',
    );
  }

  const attachmentId = `att-${crypto.randomUUID().slice(0, 8)}`;
  const sanitizedName = input.fileName.replace(/\s+/g, '-').toLowerCase();
  const storageKey = `${organizationId}/${task.id}/${attachmentId}-${sanitizedName}`;
  const now = new Date().toISOString();

  withTransaction(db, () => {
    insertAttachment(db, {
      id: attachmentId,
      organizationId,
      taskId: task.id,
      uploadedBy: actor.userId,
      fileName: input.fileName,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      checksumSha256: input.checksumSha256.toLowerCase(),
      storageKey,
      now,
    });

    recordAuditLog(db, {
      organizationId,
      actorId: actor.userId,
      actorEmail: actor.email,
      action: 'ATTACHMENT_ADDED',
      resourceType: 'attachment',
      resourceId: attachmentId,
      metadata: { taskId: task.id, fileName: input.fileName, sizeBytes: input.sizeBytes },
      requestId,
    });

    recordActivity(db, {
      organizationId,
      actorId: actor.userId,
      actorName: actor.fullName,
      entityType: 'attachment',
      entityId: task.id,
      eventType: 'attachment.created',
      summary: `Attached ${input.fileName} to "${task.title}"`,
    });
  });

  const created = findAttachmentById(db, attachmentId);
  if (!created) throw notFound('Attachment not found');
  return created;
}

export function deleteTaskAttachment(
  db: SqliteDb,
  organizationId: string,
  attachmentId: string,
  actor: { userId: string; email: string; fullName: string; role: UserRole },
  requestId: string,
): void {
  const attachment = findAttachmentById(db, attachmentId);
  if (!attachment) {
    throw notFound('Attachment not found', 'ATTACHMENT_NOT_FOUND');
  }
  if (attachment.organizationId !== organizationId) {
    throw forbidden(
      'Access to attachments in another organization is forbidden',
      'TENANT_FORBIDDEN',
    );
  }

  const canDeleteAny =
    actor.role === 'organization_owner' || actor.role === 'project_manager';
  if (!canDeleteAny && attachment.uploadedById !== actor.userId) {
    throw forbidden('You may only remove attachments you uploaded', 'ATTACHMENT_DELETE_FORBIDDEN');
  }

  withTransaction(db, () => {
    deleteAttachmentRow(db, attachmentId, organizationId);
    recordAuditLog(db, {
      organizationId,
      actorId: actor.userId,
      actorEmail: actor.email,
      action: 'ATTACHMENT_REMOVED',
      resourceType: 'attachment',
      resourceId: attachmentId,
      metadata: { taskId: attachment.taskId, fileName: attachment.fileName },
      requestId,
    });
    recordActivity(db, {
      organizationId,
      actorId: actor.userId,
      actorName: actor.fullName,
      entityType: 'attachment',
      entityId: attachment.taskId,
      eventType: 'attachment.deleted',
      summary: `Removed attachment ${attachment.fileName}`,
    });
  });
}
