import { loadConfig, validateRuntimeConfig } from './config/env';
import { createDatabase } from './db/sqlite';
import { processQueueBatch, recoverStaleProcessingJobs } from './services/queueService';
import { logger } from './utils/logger';

export function startBackgroundWorker() {
  const config = loadConfig();
  if (process.env.STRICT_ENV_VALIDATION === 'true') {
    const issues = validateRuntimeConfig(config);
    if (issues.length > 0) {
      throw new Error(`Invalid strict runtime configuration: ${issues.join('; ')}`);
    }
  }

  const db = createDatabase(config.sqlitePath);
  const workerId = `worker-${process.pid}`;
  let running = true;

  const recovery = recoverStaleProcessingJobs(db);
  logger.info('Background worker started', {
    workerId,
    pollMs: config.workerPollMs,
    recoveredOnBoot: recovery.recovered,
    deadLetteredOnBoot: recovery.deadLettered,
  });

  const tick = () => {
    if (!running) return;
    try {
      const result = processQueueBatch(db, { workerId, limit: 15 });
      if (result.processed > 0) {
        logger.info('Worker processed batch', {
          workerId,
          processed: result.processed,
          completed: result.completed,
          retried: result.retried,
          deadLettered: result.deadLettered,
        });
      }
    } catch (err) {
      logger.error('Worker tick failed', {
        workerId,
        errorMessage: err instanceof Error ? err.message : 'Unknown error',
      });
    }
  };

  tick();
  const timer = setInterval(tick, config.workerPollMs);

  const shutdown = (signal: string) => {
    running = false;
    clearInterval(timer);
    db.close();
    logger.info('Background worker stopped cleanly', { workerId, signal });
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

if (require.main === module) {
  startBackgroundWorker();
}
