import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { AppError, badRequest, notFound } from '../utils/errors';

export interface BackupManifest {
  backupFile: string;
  checksumSha256: string;
  sizeBytes: number;
  createdAt: string;
  rowCounts: Record<string, number>;
}

function sha256File(filePath: string): string {
  const data = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(data).digest('hex');
}

function countCoreRows(db: DatabaseSync): Record<string, number> {
  const tables = ['organizations', 'users', 'projects', 'tasks', 'background_jobs', 'audit_logs'];
  const counts: Record<string, number> = {};
  for (const table of tables) {
    const row = db.prepare(`SELECT COUNT(*) AS cnt FROM ${table}`).get() as { cnt: number };
    counts[table] = Number(row.cnt);
  }
  return counts;
}

export function createVerifiedBackup(sourceDbPath: string, backupDir: string): BackupManifest {
  if (!fs.existsSync(sourceDbPath)) {
    throw notFound('Source database file does not exist', 'BACKUP_SOURCE_NOT_FOUND');
  }

  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = path.join(backupDir, `worksphere-${stamp}.db`);
  const manifestFile = `${backupFile}.json`;

  const srcDb = new DatabaseSync(sourceDbPath);
  let rowCounts: Record<string, number>;
  try {
    const check = srcDb.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
    if (check.integrity_check !== 'ok') {
      throw new AppError(500, 'BACKUP_INTEGRITY_FAILED', 'Source database failed integrity check');
    }
    rowCounts = countCoreRows(srcDb);
  } finally {
    srcDb.close();
  }

  fs.copyFileSync(sourceDbPath, backupFile);
  const checksumSha256 = sha256File(backupFile);
  const sizeBytes = fs.statSync(backupFile).size;

  const manifest: BackupManifest = {
    backupFile,
    checksumSha256,
    sizeBytes,
    createdAt: new Date().toISOString(),
    rowCounts,
  };
  fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2), 'utf8');
  return manifest;
}

export function verifyAndRestoreBackup(
  backupFilePath: string,
  targetRestorePath: string,
): { restoredTo: string; checksumVerified: boolean; integrityOk: boolean; rowCounts: Record<string, number> } {
  if (!fs.existsSync(backupFilePath)) {
    throw notFound('Backup archive file was not found', 'BACKUP_NOT_FOUND');
  }

  const manifestPath = `${backupFilePath}.json`;
  if (!fs.existsSync(manifestPath)) {
    throw badRequest('Backup manifest file (.json) is missing', 'BACKUP_MANIFEST_MISSING');
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as BackupManifest;
  const actualSha = sha256File(backupFilePath);
  if (actualSha !== manifest.checksumSha256) {
    throw badRequest(
      'Backup checksum verification failed; archive may be corrupted or tampered',
      'BACKUP_CHECKSUM_MISMATCH',
    );
  }

  const verifyDb = new DatabaseSync(backupFilePath);
  let restoredCounts: Record<string, number>;
  try {
    const check = verifyDb.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
    if (check.integrity_check !== 'ok') {
      throw badRequest('Backup SQLite integrity check failed', 'BACKUP_INTEGRITY_FAILED');
    }
    restoredCounts = countCoreRows(verifyDb);
  } finally {
    verifyDb.close();
  }

  fs.mkdirSync(path.dirname(targetRestorePath), { recursive: true });
  fs.copyFileSync(backupFilePath, targetRestorePath);

  return {
    restoredTo: targetRestorePath,
    checksumVerified: true,
    integrityOk: true,
    rowCounts: restoredCounts,
  };
}
