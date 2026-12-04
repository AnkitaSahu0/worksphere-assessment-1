import { loadConfig, validateRuntimeConfig } from './config/env';
import { createDatabase } from './db/sqlite';
import { createApp } from './app';
import { logger } from './utils/logger';

const config = loadConfig();
if (process.env.STRICT_ENV_VALIDATION === 'true') {
  const issues = validateRuntimeConfig(config);
  if (issues.length > 0) {
    logger.error('Startup blocked by strict environment validation', { issues });
    process.exit(1);
  }
}
const db = createDatabase(config.sqlitePath);
const app = createApp(config, db);

const server = app.listen(config.port, () => {
  logger.info('WorkSphere API listening', {
    port: config.port,
    env: config.nodeEnv,
    docsUrl: `http://localhost:${config.port}/api/docs`,
  });
});

let shuttingDown = false;
function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info('Graceful shutdown initiated', { signal });

  server.close((err) => {
    if (err) {
      logger.error('Error while closing HTTP server', { errorMessage: err.message });
      process.exit(1);
    }
    try {
      db.close();
    } catch {
      // Ignore already-closed db
    }
    logger.info('WorkSphere API shut down cleanly');
    process.exit(0);
  });

  setTimeout(() => {
    logger.warn('Forced shutdown after timeout');
    process.exit(1);
  }, 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
