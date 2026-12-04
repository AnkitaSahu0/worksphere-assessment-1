import type { AttachmentDto } from '@worksphere/shared';
import type { SqliteDb } from '../db/sqlite';

interface AttachmentRow {
  id: string;
  organization_id: string;
  task_id: string;
  uploaded_by: string;
  uploaded_by_name: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  checksum_sha256: string;
  storage_key: string;
  created_at: string;
}

const ATTACHMENT_SELECT = `
  SELECT a.id, a.organization_id, a.task_id, a.uploaded_by, u.full_name AS uploaded_by_name,
         a.file_name, a.mime_type, a.size_bytes, a.checksum_sha256, a.storage_key, a.created_at
  FROM attachments a
  JOIN users u ON u.id = a.uploaded_by
`;

function mapAttachment(row: AttachmentRow): AttachmentDto {
  return {
    id: row.id,
    organizationId: row.organization_id,
    taskId: row.task_id,
    uploadedById: row.uploaded_by,
    uploadedByName: row.uploaded_by_name,
    fileName: row.file_name,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    checksumSha256: row.checksum_sha256,
    storageKey: row.storage_key,
    createdAt: row.created_at,
  };
}

export function findAttachmentsByTask(
  db: SqliteDb,
  organizationId: string,
  taskId: string,
): AttachmentDto[] {
  const rows = db
    .prepare(
      `${ATTACHMENT_SELECT} WHERE a.organization_id = ? AND a.task_id = ? ORDER BY a.created_at DESC`,
    )
    .all(organizationId, taskId) as unknown as AttachmentRow[];
  return rows.map(mapAttachment);
}

export function findAttachmentById(db: SqliteDb, attachmentId: string): AttachmentDto | null {
  const row = db
    .prepare(`${ATTACHMENT_SELECT} WHERE a.id = ?`)
    .get(attachmentId) as AttachmentRow | undefined;
  return row ? mapAttachment(row) : null;
}

export function insertAttachment(
  db: SqliteDb,
  params: {
    id: string;
    organizationId: string;
    taskId: string;
    uploadedBy: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    checksumSha256: string;
    storageKey: string;
    now: string;
  },
): void {
  db.prepare(
    `INSERT INTO attachments
      (id, organization_id, task_id, uploaded_by, file_name, mime_type, size_bytes, checksum_sha256, storage_key, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    params.id,
    params.organizationId,
    params.taskId,
    params.uploadedBy,
    params.fileName,
    params.mimeType,
    params.sizeBytes,
    params.checksumSha256,
    params.storageKey,
    params.now,
  );
}

export function deleteAttachmentRow(
  db: SqliteDb,
  attachmentId: string,
  organizationId: string,
): void {
  db.prepare('DELETE FROM attachments WHERE id = ? AND organization_id = ?').run(
    attachmentId,
    organizationId,
  );
}
