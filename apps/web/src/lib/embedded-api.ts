import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createApp, createDatabase, loadConfig } from '@worksphere/api';

let serverPromise: Promise<string> | null = null;

/**
 * Lazily starts the Express API on an ephemeral localhost port when no external
 * INTERNAL_API_URL is configured (such as single-project Vercel deployments).
 */
export function getEmbeddedApiBaseUrl(): Promise<string> {
  if (!serverPromise) {
    serverPromise = new Promise<string>((resolve, reject) => {
      try {
        const config = loadConfig();
        const db = createDatabase(config.sqlitePath);
        const app = createApp(config, db);
        const server: Server = app.listen(0, '127.0.0.1', () => {
          const addr = server.address() as AddressInfo | null;
          if (!addr) {
            reject(new Error('Failed to bind embedded WorkSphere API server'));
            return;
          }
          resolve(`http://127.0.0.1:${addr.port}/api/v1`);
        });
        server.on('error', reject);
      } catch (err) {
        serverPromise = null;
        reject(err);
      }
    });
  }
  return serverPromise;
}

export async function resolveInternalApiBaseUrl(): Promise<string> {
  const configured = process.env.INTERNAL_API_URL?.trim();
  if (configured) {
    return configured;
  }
  return getEmbeddedApiBaseUrl();
}
