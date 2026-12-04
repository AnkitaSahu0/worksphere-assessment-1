import crypto from 'node:crypto';
import type { CommentDto, CreateCommentInput, UserRole } from '@worksphere/shared';
import { type SqliteDb, withTransaction } from '../db/sqlite';
import {
  deleteCommentRow,
  findCommentById,
  findCommentsByTask,
  insertComment,
} from '../repositories/commentRepository';
import { forbidden, notFound } from '../utils/errors';
import { recordActivity } from './activityService';
import { recordAuditLog } from './auditService';
import { getTaskById } from './taskService';

export function listTaskComments(
  db: SqliteDb,
  organizationId: string,
  taskId: string,
): CommentDto[] {
  getTaskById(db, organizationId, taskId);
  return findCommentsByTask(db, organizationId, taskId);
}

export function createTaskComment(
  db: SqliteDb,
  organizationId: string,
  taskId: string,
  input: CreateCommentInput,
  actor: { userId: string; email: string; fullName: string },
  requestId: string,
): CommentDto {
  const task = getTaskById(db, organizationId, taskId);
  const commentId = `cmt-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();

  withTransaction(db, () => {
    insertComment(db, {
      id: commentId,
      organizationId,
      taskId: task.id,
      authorId: actor.userId,
      body: input.body,
      now,
    });

    recordAuditLog(db, {
      organizationId,
      actorId: actor.userId,
      actorEmail: actor.email,
      action: 'COMMENT_CREATED',
      resourceType: 'comment',
      resourceId: commentId,
      metadata: { taskId: task.id },
      requestId,
    });

    recordActivity(db, {
      organizationId,
      actorId: actor.userId,
      actorName: actor.fullName,
      entityType: 'comment',
      entityId: task.id,
      eventType: 'comment.created',
      summary: `Commented on "${task.title}"`,
    });
  });

  const created = findCommentById(db, commentId);
  if (!created) throw notFound('Comment not found');
  return created;
}

export function deleteTaskComment(
  db: SqliteDb,
  organizationId: string,
  commentId: string,
  actor: { userId: string; email: string; fullName: string; role: UserRole },
  requestId: string,
): void {
  const comment = findCommentById(db, commentId);
  if (!comment) {
    throw notFound('Comment not found', 'COMMENT_NOT_FOUND');
  }
  if (comment.organizationId !== organizationId) {
    throw forbidden('Access to comments in another organization is forbidden', 'TENANT_FORBIDDEN');
  }

  const canDeleteAny =
    actor.role === 'organization_owner' || actor.role === 'project_manager';
  if (!canDeleteAny && comment.authorId !== actor.userId) {
    throw forbidden('You may only delete your own comments', 'COMMENT_DELETE_FORBIDDEN');
  }

  withTransaction(db, () => {
    deleteCommentRow(db, commentId, organizationId);
    recordAuditLog(db, {
      organizationId,
      actorId: actor.userId,
      actorEmail: actor.email,
      action: 'COMMENT_DELETED',
      resourceType: 'comment',
      resourceId: commentId,
      metadata: { taskId: comment.taskId },
      requestId,
    });
    recordActivity(db, {
      organizationId,
      actorId: actor.userId,
      actorName: actor.fullName,
      entityType: 'comment',
      entityId: comment.taskId,
      eventType: 'comment.deleted',
      summary: `Removed a comment on task ${comment.taskId}`,
    });
  });
}
