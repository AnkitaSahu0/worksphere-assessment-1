import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  corsOrigin: string;
  jwtAccessSecret: string;
  jwtRefreshSecret: string;
  jwtAccessTtl: string;
  jwtRefreshTtlDays: number;
  sqlitePath: string;
  cookieSecure: boolean;
  analyticsServiceUrl: string;
  analyticsServiceKey: string;
  webhookSigningSecret: string;
  storageSigningSecret: string;
}

export function loadConfig(): AppConfig {
  const nodeEnv =
    process.env.NODE_ENV === 'production'
      ? 'production'
      : process.env.NODE_ENV === 'test'
        ? 'test'
        : 'development';

  return {
    nodeEnv,
    port: Number(process.env.API_PORT ?? 4000),
    corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:3000',
    jwtAccessSecret:
      process.env.JWT_ACCESS_SECRET ?? 'dev-only-worksphere-access-secret-key-2026',
    jwtRefreshSecret:
      process.env.JWT_REFRESH_SECRET ?? 'dev-only-worksphere-refresh-secret-key-2026',
    jwtAccessTtl: process.env.JWT_ACCESS_TTL ?? '15m',
    jwtRefreshTtlDays: Number(process.env.JWT_REFRESH_TTL_DAYS ?? 7),
    sqlitePath:
      process.env.SQLITE_PATH ??
      (process.env.VERCEL
        ? '/tmp/worksphere.db'
        : path.resolve(process.cwd(), 'data/worksphere.db')),
    cookieSecure: nodeEnv === 'production',
    analyticsServiceUrl: (process.env.ANALYTICS_SERVICE_URL ?? 'http://127.0.0.1:8001').replace(/\/$/, ''),
    analyticsServiceKey: process.env.ANALYTICS_SERVICE_KEY ?? 'dev-analytics-service-key-2026',
    webhookSigningSecret:
      process.env.WEBHOOK_SIGNING_SECRET ?? 'dev-only-worksphere-webhook-signing-secret-2026',
    storageSigningSecret:
      process.env.STORAGE_SIGNING_SECRET ?? 'dev-only-worksphere-storage-signing-secret-2026',
  };
}
