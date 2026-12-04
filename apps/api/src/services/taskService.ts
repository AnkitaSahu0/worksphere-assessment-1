import crypto from 'node:crypto';
import type {
  CreateTaskInput,
  TaskDto,
  TaskPriority,
  TaskStatus,
  UpdateTaskInput,
  UserRole,
} from '@worksphere/shared';
import { type SqliteDb, withTransaction } from '../db/sqlite';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors';
import { recordActivity } from './activityService';
import { recordAuditLog } from './auditService';

interface TaskRow {
  id: string;
  organization_id: string;
  project_id: string;
  project_key: string;
  project_name: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  assignee_id: string | null;
  assignee_name: string | null;
  due_date: string;
  created_by_name: string;
  version: number;
  created_at: string;
  updated_at: string;
}

const TASK_SELECT = `
  SELECT t.id, t.organization_id, t.project_id, p.project_key, p.name AS project_name,
         t.title, t.description, t.status, t.priority, t.assignee_id,
         a.full_name AS assignee_name, t.due_date, c.full_name AS created_by_name,
         t.version, t.created_at, t.updated_at
  FROM tasks t
  JOIN projects p ON p.id = t.project_id
  LEFT JOIN users a ON a.id = t.assignee_id
  JOIN users c ON c.id = t.created_by
`;

function mapTaskRow(row: TaskRow): TaskDto {
  return {
    id: row.id,
    organizationId: row.organization_id,
    projectId: row.project_id,
    projectKey: row.project_key,
    projectName: row.project_name,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    assigneeId: row.assignee_id,
    assigneeName: row.assignee_name,
    dueDate: row.due_date,
    createdByName: row.created_by_name,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listTasks(
  db: SqliteDb,
  organizationId: string,
  filters?: { projectId?: string; status?: string; assigneeId?: string; q?: string },
): TaskDto[] {
  const where = ['t.organization_id = ?'];
  const params: string[] = [organizationId];

  if (filters?.projectId) {
    where.push('t.project_id = ?');
    params.push(filters.projectId);
  }
  if (filters?.status && filters.status !== 'all') {
    where.push('t.status = ?');
    params.push(filters.status);
  }
  if (filters?.assigneeId) {
    where.push('t.assignee_id = ?');
    params.push(filters.assigneeId);
  }
  if (filters?.q && filters.q.trim()) {
    where.push('(lower(t.title) LIKE ? OR lower(p.project_key) LIKE ?)');
    const pattern = `%${filters.q.trim().toLowerCase()}%`;
    params.push(pattern, pattern);
  }

  const rows = db
    .prepare(`${TASK_SELECT} WHERE ${where.join(' AND ')} ORDER BY t.updated_at DESC`)
    .all(...params) as unknown as TaskRow[];

  return rows.map(mapTaskRow);
}

export function getTaskById(db: SqliteDb, organizationId: string, taskId: string): TaskDto {
  const row = db.prepare(`${TASK_SELECT} WHERE t.id = ?`).get(taskId) as TaskRow | undefined;
  if (!row) {
    throw notFound('Task not found', 'TASK_NOT_FOUND');
  }
  if (row.organization_id !== organizationId) {
    throw forbidden('Access to tasks in another organization is forbidden', 'TENANT_FORBIDDEN');
  }
  return mapTaskRow(row);
}

export function createTask(
  db: SqliteDb,
  organizationId: string,
  input: CreateTaskInput,
  actor: { userId: string; email: string; fullName?: string },
  requestId: string,
): TaskDto {
  const project = db
    .prepare('SELECT id, organization_id FROM projects WHERE id = ?')
    .get(input.projectId) as { id: string; organization_id: string } | undefined;

  if (!project) {
    throw badRequest('Selected project does not exist', 'INVALID_PROJECT');
  }
  if (project.organization_id !== organizationId) {
    throw forbidden('Cannot create tasks in another organization project', 'TENANT_FORBIDDEN');
  }

  const assigneeId = input.assigneeId ? input.assigneeId : null;
  if (assigneeId) {
    const assignee = db
      .prepare('SELECT id, organization_id FROM users WHERE id = ?')
      .get(assigneeId) as { id: string; organization_id: string | null } | undefined;
    if (!assignee) {
      throw badRequest('Selected assignee does not exist', 'INVALID_ASSIGNEE');
    }
    if (assignee.organization_id !== organizationId) {
      throw forbidden('Cannot assign tasks to users outside your organization', 'TENANT_FORBIDDEN');
    }
  }

  const taskId = `tsk-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();

  withTransaction(db, () => {
    db.prepare(
      `INSERT INTO tasks (id, organization_id, project_id, title, description, status, priority, assignee_id, due_date, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      taskId,
      organizationId,
      input.projectId,
      input.title,
      input.description,
      input.status,
      input.priority,
      assigneeId,
      input.dueDate,
      actor.userId,
      now,
      now,
    );

    recordAuditLog(db, {
      organizationId,
      actorId: actor.userId,
      actorEmail: actor.email,
      action: 'TASK_CREATED',
      resourceType: 'task',
      resourceId: taskId,
      metadata: { projectId: input.projectId, title: input.title, priority: input.priority },
      requestId,
    });

    recordActivity(db, {
      organizationId,
      actorId: actor.userId,
      actorName: actor.fullName ?? actor.email,
      entityType: 'task',
      entityId: taskId,
      eventType: 'task.created',
      summary: `Created task "${input.title}"`,
    });
  });

  return getTaskById(db, organizationId, taskId);
}

export function updateTask(
  db: SqliteDb,
  organizationId: string,
  taskId: string,
  input: UpdateTaskInput,
  actor: { userId: string; email: string; fullName?: string; role: UserRole },
  requestId: string,
): TaskDto {
  const existing = getTaskById(db, organizationId, taskId);

  // Team members may only update the status/description of tasks assigned to them.
  if (actor.role === 'team_member') {
    if (existing.assigneeId !== actor.userId) {
      throw forbidden(
        'Team members may only update tasks assigned to them',
        'TASK_ASSIGNEE_FORBIDDEN',
      );
    }
    const disallowedFields = (['title', 'priority', 'assigneeId', 'dueDate'] as const).filter(
      (k) => input[k] !== undefined,
    );
    if (disallowedFields.length > 0) {
      throw forbidden(
        `Team members cannot modify ${disallowedFields.join(', ')}. Contact your project manager.`,
        'ROLE_FIELD_FORBIDDEN',
      );
    }
  }

  if (input.assigneeId !== undefined && input.assigneeId !== null) {
    const assignee = db
      .prepare('SELECT id, organization_id FROM users WHERE id = ?')
      .get(input.assigneeId) as { id: string; organization_id: string | null } | undefined;
    if (!assignee) {
      throw badRequest('Selected assignee does not exist', 'INVALID_ASSIGNEE');
    }
    if (assignee.organization_id !== organizationId) {
      throw forbidden('Cannot assign tasks to users outside your organization', 'TENANT_FORBIDDEN');
    }
  }

  const nextAssigneeId =
    input.assigneeId === undefined ? existing.assigneeId : input.assigneeId;

  const now = new Date().toISOString();
  withTransaction(db, () => {
    const whereClause =
      input.expectedVersion !== undefined
        ? 'WHERE id = ? AND organization_id = ? AND version = ?'
        : 'WHERE id = ? AND organization_id = ?';

    const params = [
      input.title ?? existing.title,
      input.description ?? existing.description,
      input.status ?? existing.status,
      input.priority ?? existing.priority,
      nextAssigneeId,
      input.dueDate ?? existing.dueDate,
      now,
      taskId,
      organizationId,
      ...(input.expectedVersion !== undefined ? [input.expectedVersion] : []),
    ];

    const result = db
      .prepare(
        `UPDATE tasks
         SET title = ?, description = ?, status = ?, priority = ?, assignee_id = ?, due_date = ?, version = version + 1, updated_at = ?
         ${whereClause}`,
      )
      .run(...params);

    if (Number(result.changes) === 0) {
      throw conflict(
        'This task was modified by another user. Refresh and retry.',
        'CONCURRENCY_CONFLICT',
      );
    }

    recordAuditLog(db, {
      organizationId,
      actorId: actor.userId,
      actorEmail: actor.email,
      action: 'TASK_UPDATED',
      resourceType: 'task',
      resourceId: taskId,
      metadata: { updatedFields: Object.keys(input), status: input.status ?? existing.status },
      requestId,
    });

    recordActivity(db, {
      organizationId,
      actorId: actor.userId,
      actorName: actor.fullName ?? actor.email,
      entityType: 'task',
      entityId: taskId,
      eventType: input.status === 'done' ? 'task.completed' : 'task.updated',
      summary: `Updated task "${input.title ?? existing.title}" (${input.status ?? existing.status})`,
    });
  });

  return getTaskById(db, organizationId, taskId);
}

export function deleteTask(
  db: SqliteDb,
  organizationId: string,
  taskId: string,
  actor: { userId: string; email: string; fullName?: string },
  requestId: string,
): void {
  const existing = getTaskById(db, organizationId, taskId);

  withTransaction(db, () => {
    db.prepare('DELETE FROM tasks WHERE id = ? AND organization_id = ?').run(
      taskId,
      organizationId,
    );
    recordAuditLog(db, {
      organizationId,
      actorId: actor.userId,
      actorEmail: actor.email,
      action: 'TASK_DELETED',
      resourceType: 'task',
      resourceId: taskId,
      metadata: { title: existing.title, projectKey: existing.projectKey },
      requestId,
    });

    recordActivity(db, {
      organizationId,
      actorId: actor.userId,
      actorName: actor.fullName ?? actor.email,
      entityType: 'task',
      entityId: taskId,
      eventType: 'task.deleted',
      summary: `Deleted task "${existing.title}"`,
    });
  });
}
