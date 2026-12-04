import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../app';
import { loadConfig } from '../config/env';
import { createDatabase, type SqliteDb } from '../db/sqlite';

describe('Assessment 13 — OpenAPI / Swagger Documentation & Versioning Contracts', () => {
  let db: SqliteDb;
  let app: Express;

  beforeEach(() => {
    const config = {
      ...loadConfig(),
      nodeEnv: 'test' as const,
      sqlitePath: ':memory:',
      cookieSecure: false,
    };
    db = createDatabase(':memory:');
    app = createApp(config, db);
  });

  afterEach(() => {
    db.close();
  });

  it('publishes complete OpenAPI JSON spec with auth, validation errors, pagination, webhooks, rate limits, and examples', async () => {
    const res = await request(app).get('/api/v1/openapi.json');
    expect(res.status).toBe(200);
    expect(res.headers['x-api-version']).toBe('v1');

    const spec = res.body as {
      openapi: string;
      components: {
        securitySchemes: Record<string, unknown>;
        responses: Record<string, unknown>;
        parameters: Record<string, unknown>;
      };
      paths: Record<string, Record<string, { responses?: Record<string, unknown> }>>;
    };

    expect(spec.openapi).toMatch(/^3\.0/);
    expect(Object.keys(spec.components.securitySchemes)).toEqual(
      expect.arrayContaining(['bearerAuth', 'cookieAuth', 'webhookHmac']),
    );
    expect(Object.keys(spec.components.responses)).toEqual(
      expect.arrayContaining(['ValidationError', 'RateLimitedError']),
    );
    expect(Object.keys(spec.components.parameters)).toEqual(
      expect.arrayContaining(['PageParam', 'PageSizeParam']),
    );
    expect(spec.paths['/auth/login']?.post?.responses).toHaveProperty('429');
    expect(spec.paths['/integrations/webhooks/billing']?.post?.responses).toHaveProperty('401');
    expect(spec.paths['/activity']?.get).toBeDefined();
  });

  it('serves interactive Swagger UI at /api/docs', async () => {
    const res = await request(app).get('/api/docs/');
    expect(res.status).toBe(200);
    expect(res.text.toLowerCase()).toContain('swagger');
  });
});
