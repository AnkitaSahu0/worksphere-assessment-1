import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { SqliteDb } from './sqlite';

export interface MigrationRecord {
  version: string;
  name: string;
  checksum: string;
  appliedAt: string;
}

export interface MigrationFile {
  version: string;
  name: string;
  sql: string;
  checksum: string;
}

export function loadMigrationFiles(migrationsDir: string): MigrationFile[] {
  if (!fs.existsSync(migrationsDir)) {
    return [];
  }
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  return files.map((fileName) => {
    const fullPath = path.join(migrationsDir, fileName);
    const sql = fs.readFileSync(fullPath, 'utf8');
    const checksum = crypto.createHash('sha256').update(sql).digest('hex');
    const [versionPart] = fileName.split('_');
    return {
      version: versionPart || fileName,
      name: fileName,
      sql,
      checksum,
    };
  });
}

export function ensureMigrationsTable(db: SqliteDb): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      checksum TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}

export function getAppliedMigrations(db: SqliteDb): MigrationRecord[] {
  ensureMigrationsTable(db);
  const rows = db
    .prepare(
      'SELECT version, name, checksum, applied_at FROM schema_migrations ORDER BY version ASC',
    )
    .all() as unknown as {
    version: string;
    name: string;
    checksum: string;
    applied_at: string;
  }[];

  return rows.map((r) => ({
    version: r.version,
    name: r.name,
    checksum: r.checksum,
    appliedAt: r.applied_at,
  }));
}

export function runSqliteMigrations(
  db: SqliteDb,
  migrations: Array<{ version: string; name: string; sql: string }>,
): { applied: string[]; skipped: string[] } {
  ensureMigrationsTable(db);

  const applied: string[] = [];
  const skipped: string[] = [];

  for (const migration of migrations) {
    const checksum = crypto.createHash('sha256').update(migration.sql).digest('hex');
    const existing = db
      .prepare('SELECT version, checksum FROM schema_migrations WHERE version = ?')
      .get(migration.version) as { version: string; checksum: string } | undefined;

    if (existing) {
      if (existing.checksum !== checksum) {
        throw new Error(
          `Migration checksum mismatch for version ${migration.version} (${migration.name})`,
        );
      }
      skipped.push(migration.name);
      continue;
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(migration.sql);
      db.prepare(
        'INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (?, ?, ?, ?)',
      ).run(migration.version, migration.name, checksum, new Date().toISOString());
      db.exec('COMMIT');
      applied.push(migration.name);
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  return { applied, skipped };
}
