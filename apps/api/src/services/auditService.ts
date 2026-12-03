import crypto from 'node:crypto';
import type { AuditLogDto } from '@worksphere/shared';
import type { SqliteDb } from '../db/sqlite';

export interface RecordAuditParams {
  organizationId: string | null;
  actorId: string | null;
  actorEmail: string;
  action: string;
  resourceType: string;
  resourceId: string;
  metadata?: Record<string, unknown>;
  requestId: string;
}

export function recordAuditLog(db: SqliteDb, params: RecordAuditParams): void {
  db.prepare(
    `INSERT INTO audit_logs
      (id, organization_id, actor_id, actor_email, action, resource_type, resource_id, metadata, request_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    crypto.randomUUID(),
    params.organizationId,
    params.actorId,
    params.actorEmail,
    params.action,
    params.resourceType,
    params.resourceId,
    JSON.stringify(params.metadata ?? {}),
    params.requestId,
    new Date().toISOString(),
  );
}

interface AuditRow {
  id: string;
  organization_id: string | null;
  organization_name: string | null;
  actor_email: string;
  action: string;
  resource_type: string;
  resource_id: string;
  metadata: string;
  request_id: string;
  created_at: string;
}

export function listAuditLogs(
  db: SqliteDb,
  options: { organizationId?: string | null; page?: number; pageSize?: number; action?: string },
): { items: AuditLogDto[]; total: number; page: number; pageSize: number } {
  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(50, Math.max(1, options.pageSize ?? 20));
  const offset = (page - 1) * pageSize;

  const whereClauses: string[] = [];
  const params: (string | number)[] = [];

  if (options.organizationId !== undefined && options.organizationId !== null) {
    whereClauses.push('a.organization_id = ?');
    params.push(options.organizationId);
  }
  if (options.action && options.action.trim()) {
    whereClauses.push('a.action LIKE ?');
    params.push(`%${options.action.trim()}%`);
  }

  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

  const totalRow = db
    .prepare(`SELECT COUNT(*) AS count FROM audit_logs a ${whereSql}`)
    .get(...params) as { count: number };

  const rows = db
    .prepare(
      `SELECT a.id, a.organization_id, o.name AS organization_name, a.actor_email, a.action,
              a.resource_type, a.resource_id, a.metadata, a.request_id, a.created_at
       FROM audit_logs a
       LEFT JOIN organizations o ON o.id = a.organization_id
       ${whereSql}
       ORDER BY a.created_at DESC
       LIMIT ? OFFSET ?`,
    )
    .all(...params, pageSize, offset) as unknown as AuditRow[];

  return {
    items: rows.map((row) => ({
      id: row.id,
      organizationId: row.organization_id,
      organizationName: row.organization_name,
      actorEmail: row.actor_email,
      action: row.action,
      resourceType: row.resource_type,
      resourceId: row.resource_id,
      metadata: safeParseJson(row.metadata),
      requestId: row.request_id,
      createdAt: row.created_at,
    })),
    total: totalRow.count,
    page,
    pageSize,
  };
}

function safeParseJson(raw: string): Record<string, unknown> {
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}
