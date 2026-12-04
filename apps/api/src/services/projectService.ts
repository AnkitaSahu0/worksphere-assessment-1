import crypto from 'node:crypto';
import type {
  CreateProjectInput,
  ProjectDto,
  ProjectStatus,
  UpdateProjectInput,
} from '@worksphere/shared';
import { type SqliteDb, withTransaction } from '../db/sqlite';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors';
import { recordActivity } from './activityService';
import { recordAuditLog } from './auditService';

interface ProjectRow {
  id: string;
  organization_id: string;
  project_key: string;
  name: string;
  description: string;
  status: ProjectStatus;
  lead_user_id: string | null;
  lead_name: string | null;
  target_date: string;
  task_count: number;
  completed_task_count: number;
  version: number;
  created_at: string;
}

function mapProjectRow(row: ProjectRow): ProjectDto {
  return {
    id: row.id,
    organizationId: row.organization_id,
    projectKey: row.project_key,
    name: row.name,
    description: row.description,
    status: row.status,
    leadUserId: row.lead_user_id,
    leadName: row.lead_name,
    targetDate: row.target_date,
    taskCount: row.task_count,
    completedTaskCount: row.completed_task_count,
    version: row.version,
    createdAt: row.created_at,
  };
}

const PROJECT_SELECT = `
  SELECT p.id, p.organization_id, p.project_key, p.name, p.description, p.status,
         p.lead_user_id, u.full_name AS lead_name, p.target_date, p.version, p.created_at,
         (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) AS task_count,
         (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status = 'done') AS completed_task_count
  FROM projects p
  LEFT JOIN users u ON u.id = p.lead_user_id
`;

export function listProjects(
  db: SqliteDb,
  organizationId: string,
  filters?: { status?: string; q?: string },
): ProjectDto[] {
  const where = ['p.organization_id = ?'];
  const params: string[] = [organizationId];

  if (filters?.status && filters.status !== 'all') {
    where.push('p.status = ?');
    params.push(filters.status);
  }
  if (filters?.q && filters.q.trim()) {
    where.push('(lower(p.name) LIKE ? OR lower(p.project_key) LIKE ?)');
    const pattern = `%${filters.q.trim().toLowerCase()}%`;
    params.push(pattern, pattern);
  }

  const rows = db
    .prepare(`${PROJECT_SELECT} WHERE ${where.join(' AND ')} ORDER BY p.updated_at DESC`)
    .all(...params) as unknown as ProjectRow[];

  return rows.map(mapProjectRow);
}

export function getProjectById(db: SqliteDb, organizationId: string, projectId: string): ProjectDto {
  const row = db
    .prepare(`${PROJECT_SELECT} WHERE p.id = ?`)
    .get(projectId) as ProjectRow | undefined;

  if (!row) {
    throw notFound('Project not found', 'PROJECT_NOT_FOUND');
  }
  if (row.organization_id !== organizationId) {
    throw forbidden('Access to projects in another organization is forbidden', 'TENANT_FORBIDDEN');
  }

  return mapProjectRow(row);
}

export function createProject(
  db: SqliteDb,
  organizationId: string,
  input: CreateProjectInput,
  actor: { userId: string; email: string; fullName?: string },
  requestId: string,
): ProjectDto {
  const existingKey = db
    .prepare('SELECT id FROM projects WHERE organization_id = ? AND project_key = ?')
    .get(organizationId, input.projectKey);
  if (existingKey) {
    throw conflict(
      `Project key '${input.projectKey}' already exists in this organization`,
      'PROJECT_KEY_EXISTS',
    );
  }

  const lead = db
    .prepare('SELECT id, organization_id FROM users WHERE id = ?')
    .get(input.leadUserId) as { id: string; organization_id: string | null } | undefined;

  if (!lead) {
    throw badRequest('Selected project lead does not exist', 'INVALID_PROJECT_LEAD');
  }
  if (lead.organization_id !== organizationId) {
    throw forbidden('Project lead must belong to your organization', 'TENANT_FORBIDDEN');
  }

  const projectId = `prj-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();

  withTransaction(db, () => {
    db.prepare(
      `INSERT INTO projects (id, organization_id, project_key, name, description, status, lead_user_id, target_date, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      projectId,
      organizationId,
      input.projectKey,
      input.name,
      input.description,
      input.status,
      input.leadUserId,
      input.targetDate,
      now,
      now,
    );

    recordAuditLog(db, {
      organizationId,
      actorId: actor.userId,
      actorEmail: actor.email,
      action: 'PROJECT_CREATED',
      resourceType: 'project',
      resourceId: projectId,
      metadata: { projectKey: input.projectKey, name: input.name },
      requestId,
    });

    recordActivity(db, {
      organizationId,
      actorId: actor.userId,
      actorName: actor.fullName ?? actor.email,
      entityType: 'project',
      entityId: projectId,
      eventType: 'project.created',
      summary: `Created project ${input.name} (${input.projectKey})`,
    });
  });

  return getProjectById(db, organizationId, projectId);
}

export function updateProject(
  db: SqliteDb,
  organizationId: string,
  projectId: string,
  input: UpdateProjectInput,
  actor: { userId: string; email: string; fullName?: string },
  requestId: string,
): ProjectDto {
  const current = getProjectById(db, organizationId, projectId);

  if (input.leadUserId) {
    const lead = db
      .prepare('SELECT id, organization_id FROM users WHERE id = ?')
      .get(input.leadUserId) as { id: string; organization_id: string | null } | undefined;
    if (!lead) {
      throw badRequest('Selected project lead does not exist', 'INVALID_PROJECT_LEAD');
    }
    if (lead.organization_id !== organizationId) {
      throw forbidden('Project lead must belong to your organization', 'TENANT_FORBIDDEN');
    }
  }

  if (input.projectKey && input.projectKey !== current.projectKey) {
    const existingKey = db
      .prepare('SELECT id FROM projects WHERE organization_id = ? AND project_key = ? AND id <> ?')
      .get(organizationId, input.projectKey, projectId);
    if (existingKey) {
      throw conflict(`Project key '${input.projectKey}' already exists`, 'PROJECT_KEY_EXISTS');
    }
  }

  const now = new Date().toISOString();
  withTransaction(db, () => {
    const whereClause =
      input.expectedVersion !== undefined
        ? 'WHERE id = ? AND organization_id = ? AND version = ?'
        : 'WHERE id = ? AND organization_id = ?';

    const params = [
      input.projectKey ?? current.projectKey,
      input.name ?? current.name,
      input.description ?? current.description,
      input.status ?? current.status,
      input.leadUserId ?? current.leadUserId,
      input.targetDate ?? current.targetDate,
      now,
      projectId,
      organizationId,
      ...(input.expectedVersion !== undefined ? [input.expectedVersion] : []),
    ];

    const result = db
      .prepare(
        `UPDATE projects
         SET project_key = ?, name = ?, description = ?, status = ?, lead_user_id = ?, target_date = ?, version = version + 1, updated_at = ?
         ${whereClause}`,
      )
      .run(...params);

    if (Number(result.changes) === 0) {
      throw conflict(
        'This project was modified by another request. Refresh and retry.',
        'CONCURRENCY_CONFLICT',
      );
    }

    recordAuditLog(db, {
      organizationId,
      actorId: actor.userId,
      actorEmail: actor.email,
      action: 'PROJECT_UPDATED',
      resourceType: 'project',
      resourceId: projectId,
      metadata: { updatedFields: Object.keys(input) },
      requestId,
    });

    recordActivity(db, {
      organizationId,
      actorId: actor.userId,
      actorName: actor.fullName ?? actor.email,
      entityType: 'project',
      entityId: projectId,
      eventType: 'project.updated',
      summary: `Updated project ${input.name ?? current.name} (${input.status ?? current.status})`,
    });
  });

  return getProjectById(db, organizationId, projectId);
}
