import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { SqliteDb } from '../db/sqlite';
import { badRequest, conflict } from '../utils/errors';

export function createIdempotencyMiddleware(db: SqliteDb) {
  return function idempotencyMiddleware(req: Request, res: Response, next: NextFunction): void {
    const key = req.header('idempotency-key')?.trim();
    if (!key) {
      next();
      return;
    }

    if (key.length > 128 || !/^[a-zA-Z0-9_.:-]+$/.test(key)) {
      next(badRequest('Invalid Idempotency-Key header format', 'INVALID_IDEMPOTENCY_KEY'));
      return;
    }

    if (!req.auth) {
      next();
      return;
    }

    const requestHash = crypto
      .createHash('sha256')
      .update(JSON.stringify(req.body ?? {}))
      .digest('hex');

    const pathKey = req.baseUrl + req.path;

    const existing = db
      .prepare(
        `SELECT request_hash, response_status, response_body
         FROM idempotency_keys
         WHERE actor_id = ? AND idempotency_key = ? AND method = ? AND path = ?`,
      )
      .get(req.auth.userId, key, req.method, pathKey) as
      | { request_hash: string; response_status: number; response_body: string }
      | undefined;

    if (existing) {
      if (existing.request_hash !== requestHash) {
        next(
          conflict(
            'Idempotency-Key was already used with a different request payload',
            'IDEMPOTENCY_CONFLICT',
          ),
        );
        return;
      }

      res.setHeader('X-Idempotent-Replay', 'true');
      res.status(existing.response_status).json(JSON.parse(existing.response_body));
      return;
    }

    const originalJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      if (res.statusCode >= 200 && res.statusCode < 300 && req.auth) {
        try {
          db.prepare(
            `INSERT OR IGNORE INTO idempotency_keys
              (id, organization_id, actor_id, idempotency_key, method, path, request_hash, response_status, response_body)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            crypto.randomUUID(),
            req.auth.organizationId,
            req.auth.userId,
            key,
            req.method,
            pathKey,
            requestHash,
            res.statusCode,
            JSON.stringify(body),
          );
        } catch {
          // Do not fail response if concurrent insert already stored the key
        }
      }
      return originalJson(body);
    }) as Response['json'];

    next();
  };
}
