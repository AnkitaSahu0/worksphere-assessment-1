import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import YAML from 'yaml';
import { createApp } from '../app';
import { loadConfig } from '../config/env';
import { createDatabase, type SqliteDb } from '../db/sqlite';
import { createVerifiedBackup, verifyAndRestoreBackup } from '../services/backupService';

const REPO_ROOT = path.resolve(__dirname, '../../../..');

describe('Assessment 14 — Production Proxy, Restricted DB, Backups/Restore & Monitoring', () => {
  let db: SqliteDb;

  afterEach(() => {
    try {
      db?.close();
    } catch {
      // already closed
    }
  });

  it('creates checksummed SQLite backups, verifies integrity, and restores safely after data loss', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-backup-'));
    try {
      const dbPath = path.join(tmpDir, 'primary.db');
      const backupDir = path.join(tmpDir, 'backups');
      const restoredPath = path.join(tmpDir, 'restored.db');

      db = createDatabase(dbPath);
      const beforeCount = (db.prepare('SELECT COUNT(*) AS cnt FROM tasks').get() as { cnt: number }).cnt;
      expect(beforeCount).toBeGreaterThan(0);
      db.close();

      const manifest = createVerifiedBackup(dbPath, backupDir);
      expect(manifest.checksumSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(manifest.rowCounts.tasks).toBe(beforeCount);

      // Simulate accidental deletion of primary DB
      fs.unlinkSync(dbPath);
      expect(fs.existsSync(dbPath)).toBe(false);

      const restored = verifyAndRestoreBackup(manifest.backupFile, restoredPath);
      expect(restored.checksumVerified).toBe(true);
      expect(restored.integrityOk).toBe(true);
      expect(restored.rowCounts.tasks).toBe(beforeCount);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects tampered/corrupted or missing backups cleanly without stack traces (failure path)', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-backup-fail-'));
    try {
      const dbPath = path.join(tmpDir, 'primary.db');
      const backupDir = path.join(tmpDir, 'backups');
      db = createDatabase(dbPath);
      db.close();

      const manifest = createVerifiedBackup(dbPath, backupDir);

      // Corrupt backup archive bytes
      fs.appendFileSync(manifest.backupFile, Buffer.from('corrupted-bytes'));
      expect(() =>
        verifyAndRestoreBackup(manifest.backupFile, path.join(tmpDir, 'out.db')),
      ).toThrow(/checksum verification failed/i);

      expect(() =>
        verifyAndRestoreBackup(path.join(tmpDir, 'missing.db'), path.join(tmpDir, 'out.db')),
      ).toThrow(/was not found/i);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('exposes /api/v1/metrics in JSON and Prometheus formats without leaking secrets', async () => {
    const config = {
      ...loadConfig(),
      nodeEnv: 'test' as const,
      sqlitePath: ':memory:',
      cookieSecure: false,
    };
    db = createDatabase(':memory:');
    const app = createApp(config, db);

    const jsonMetrics = await request(app).get('/api/v1/metrics');
    expect(jsonMetrics.status).toBe(200);
    expect(jsonMetrics.body.data.service).toBe('worksphere-api');
    expect(typeof jsonMetrics.body.data.memoryRssBytes).toBe('number');
    expect(jsonMetrics.text).not.toContain('jwtAccessSecret');

    const promMetrics = await request(app).get('/api/v1/metrics?format=prometheus');
    expect(promMetrics.status).toBe(200);
    expect(promMetrics.text).toContain('worksphere_http_requests_total');
    expect(promMetrics.text).toContain('worksphere_jobs_dead_letter');
  });

  it('configures hardened TLS Nginx reverse proxy and restricts internal database/service ports in prod compose', () => {
    const nginxConf = fs.readFileSync(path.join(REPO_ROOT, 'deploy/nginx/worksphere.conf'), 'utf8');
    expect(nginxConf).toContain('TLSv1.2 TLSv1.3');
    expect(nginxConf).toContain('Strict-Transport-Security');
    expect(nginxConf).toContain('proxy_buffering off');
    expect(nginxConf).toContain('limit_req_zone');

    const prodCompose = YAML.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'docker-compose.prod.yml'), 'utf8'),
    ) as {
      services: Record<string, { ports?: string[]; environment?: Record<string, string> }>;
    };
    expect(prodCompose.services['reverse-proxy']?.ports).toEqual(
      expect.arrayContaining(['80:80', '443:443']),
    );
    expect(prodCompose.services.api?.ports).toEqual([]);
    expect(prodCompose.services.api?.environment?.STRICT_ENV_VALIDATION).toBe('true');
  });
});
