import type { CommentDto, UserRole } from '@worksphere/shared';
import type { SqliteDb } from '../db/sqlite';

interface CommentRow {
  id: string;
  organization_id: string;
  task_id: string;
  author_id: string;
  author_name: string;
  author_role: UserRole;
  body: string;
  created_at: string;
}

const COMMENT_SELECT = `
  SELECT c.id, c.organization_id, c.task_id, c.author_id,
         u.full_name AS author_name, u.role AS author_role,
         c.body, c.created_at
  FROM comments c
  JOIN users u ON u.id = c.author_id
`;

function mapComment(row: CommentRow): CommentDto {
  return {
    id: row.id,
    organizationId: row.organization_id,
    taskId: row.task_id,
    authorId: row.author_id,
    authorName: row.author_name,
    authorRole: row.author_role,
    body: row.body,
    createdAt: row.created_at,
  };
}

export function findCommentsByTask(
  db: SqliteDb,
  organizationId: string,
  taskId: string,
): CommentDto[] {
  const rows = db
    .prepare(
      `${COMMENT_SELECT} WHERE c.organization_id = ? AND c.task_id = ? ORDER BY c.created_at ASC`,
    )
    .all(organizationId, taskId) as unknown as CommentRow[];
  return rows.map(mapComment);
}

export function findCommentById(db: SqliteDb, commentId: string): CommentDto | null {
  const row = db
    .prepare(`${COMMENT_SELECT} WHERE c.id = ?`)
    .get(commentId) as CommentRow | undefined;
  return row ? mapComment(row) : null;
}

export function insertComment(
  db: SqliteDb,
  params: {
    id: string;
    organizationId: string;
    taskId: string;
    authorId: string;
    body: string;
    now: string;
  },
): void {
  db.prepare(
    `INSERT INTO comments (id, organization_id, task_id, author_id, body, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    params.id,
    params.organizationId,
    params.taskId,
    params.authorId,
    params.body,
    params.now,
    params.now,
  );
}

export function deleteCommentRow(db: SqliteDb, commentId: string, organizationId: string): void {
  db.prepare('DELETE FROM comments WHERE id = ? AND organization_id = ?').run(
    commentId,
    organizationId,
  );
}
