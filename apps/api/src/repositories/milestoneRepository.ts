import type { MilestoneDto, MilestoneStatus } from '@worksphere/shared';
import type { SqliteDb } from '../db/sqlite';

interface MilestoneRow {
  id: string;
  organization_id: string;
  project_id: string;
  project_key: string;
  project_name: string;
  title: string;
  description: string;
  due_date: string;
  status: MilestoneStatus;
  created_at: string;
  updated_at: string;
}

const MILESTONE_SELECT = `
  SELECT m.id, m.organization_id, m.project_id, p.project_key, p.name AS project_name,
         m.title, m.description, m.due_date, m.status, m.created_at, m.updated_at
  FROM milestones m
  JOIN projects p ON p.id = m.project_id
`;

function mapMilestone(row: MilestoneRow): MilestoneDto {
  return {
    id: row.id,
    organizationId: row.organization_id,
    projectId: row.project_id,
    projectKey: row.project_key,
    projectName: row.project_name,
    title: row.title,
    description: row.description,
    dueDate: row.due_date,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function findMilestonesByOrg(
  db: SqliteDb,
  organizationId: string,
  projectId?: string,
): MilestoneDto[] {
  const where = ['m.organization_id = ?'];
  const params: string[] = [organizationId];

  if (projectId) {
    where.push('m.project_id = ?');
    params.push(projectId);
  }

  const rows = db
    .prepare(`${MILESTONE_SELECT} WHERE ${where.join(' AND ')} ORDER BY m.due_date ASC`)
    .all(...params) as unknown as MilestoneRow[];

  return rows.map(mapMilestone);
}

export function findMilestoneRowById(db: SqliteDb, milestoneId: string): MilestoneDto | null {
  const row = db
    .prepare(`${MILESTONE_SELECT} WHERE m.id = ?`)
    .get(milestoneId) as MilestoneRow | undefined;
  return row ? mapMilestone(row) : null;
}

export function insertMilestone(
  db: SqliteDb,
  params: {
    id: string;
    organizationId: string;
    projectId: string;
    title: string;
    description: string;
    dueDate: string;
    status: MilestoneStatus;
    now: string;
  },
): void {
  db.prepare(
    `INSERT INTO milestones (id, organization_id, project_id, title, description, due_date, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    params.id,
    params.organizationId,
    params.projectId,
    params.title,
    params.description,
    params.dueDate,
    params.status,
    params.now,
    params.now,
  );
}

export function updateMilestoneRow(
  db: SqliteDb,
  params: {
    id: string;
    organizationId: string;
    title: string;
    description: string;
    dueDate: string;
    status: MilestoneStatus;
    now: string;
  },
): void {
  db.prepare(
    `UPDATE milestones
     SET title = ?, description = ?, due_date = ?, status = ?, updated_at = ?
     WHERE id = ? AND organization_id = ?`,
  ).run(
    params.title,
    params.description,
    params.dueDate,
    params.status,
    params.now,
    params.id,
    params.organizationId,
  );
}

export function deleteMilestoneRow(
  db: SqliteDb,
  milestoneId: string,
  organizationId: string,
): void {
  db.prepare('DELETE FROM milestones WHERE id = ? AND organization_id = ?').run(
    milestoneId,
    organizationId,
  );
}
