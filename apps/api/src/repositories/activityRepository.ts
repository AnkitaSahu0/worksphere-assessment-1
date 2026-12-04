import crypto from 'node:crypto';
import type { ActivityEventDto } from '@worksphere/shared';
import type { SqliteDb } from '../db/sqlite';

export interface InsertActivityParams {
  organizationId: string;
  actorId: string | null;
  actorName: string;
  entityType: string;
  entityId: string;
  eventType: string;
  summary: string;
}

export function insertActivityEvent(db: SqliteDb, params: InsertActivityParams): void {
  db.prepare(
    `INSERT INTO activity_events
      (id, organization_id, actor_id, actor_name, entity_type, entity_id, event_type, summary, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    `act-${crypto.randomUUID().slice(0, 8)}`,
    params.organizationId,
    params.actorId,
    params.actorName,
    params.entityType,
    params.entityId,
    params.eventType,
    params.summary,
    new Date().toISOString(),
  );
}

interface ActivityRow {
  id: string;
  organization_id: string;
  actor_id: string | null;
  actor_name: string;
  entity_type: string;
  entity_id: string;
  event_type: string;
  summary: string;
  created_at: string;
}

export function findActivityEvents(
  db: SqliteDb,
  options: {
    organizationId: string;
    entityType?: string;
    entityId?: string;
    page: number;
    pageSize: number;
  },
): { items: ActivityEventDto[]; total: number } {
  const where = ['organization_id = ?'];
  const params: (string | number)[] = [options.organizationId];

  if (options.entityType && options.entityType !== 'all') {
    where.push('entity_type = ?');
    params.push(options.entityType);
  }
  if (options.entityId) {
    where.push('entity_id = ?');
    params.push(options.entityId);
  }

  const whereSql = `WHERE ${where.join(' AND ')}`;
  const offset = (options.page - 1) * options.pageSize;

  const totalRow = db
    .prepare(`SELECT COUNT(*) AS count FROM activity_events ${whereSql}`)
    .get(...params) as { count: number };

  const rows = db
    .prepare(
      `SELECT id, organization_id, actor_id, actor_name, entity_type, entity_id, event_type, summary, created_at
       FROM activity_events
       ${whereSql}
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`,
    )
    .all(...params, options.pageSize, offset) as unknown as ActivityRow[];

  return {
    items: rows.map((row) => ({
      id: row.id,
      organizationId: row.organization_id,
      actorId: row.actor_id,
      actorName: row.actor_name,
      entityType: row.entity_type,
      entityId: row.entity_id,
      eventType: row.event_type,
      summary: row.summary,
      createdAt: row.created_at,
    })),
    total: totalRow.count,
  };
}
