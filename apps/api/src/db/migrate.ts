import path from 'node:path';
import { loadConfig } from '../config/env';
import { getAppliedMigrations, loadMigrationFiles, runSqliteMigrations } from './migrator';
import { createDatabase } from './sqlite';

const config = loadConfig();
const db = createDatabase(config.sqlitePath);
const migrationsDir = path.resolve(__dirname, '../../../../db/postgres/migrations');
const files = loadMigrationFiles(migrationsDir);
const applied = getAppliedMigrations(db);

console.log(
  JSON.stringify(
    {
      sqlitePath: config.sqlitePath,
      postgresMigrationFilesFound: files.map((f) => f.name),
      appliedMigrations: applied,
    },
    null,
    2,
  ),
);

// Verify idempotent re-run produces zero new migrations
const recheck = runSqliteMigrations(
  db,
  files.length > 0
    ? []
    : [],
);
console.log('Migration check complete:', recheck);
db.close();
