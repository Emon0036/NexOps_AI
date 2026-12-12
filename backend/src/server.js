import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { createDatabasePool, pingDatabase } from './db/pool.js';
import { createLogger } from './shared/logger.js';
import { startMetaWebhookWorker } from './modules/webhooks/metaWebhook.worker.js';
import { attachRealtimeServer } from './realtime/socket.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

// Local development reads the ignored backend/.env file. Deployments provide real env vars.
const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

let config;
try {
  config = loadConfig();
} catch (error) {
  // Fail closed: never start with invalid configuration.
  console.error(error.message);
  process.exit(1);
}

const logger = createLogger(config);
const db = createDatabasePool(config.database, { logger });
const app = createApp({ config, logger, db });

const server = app.listen(config.port, () => {
  logger.info({ port: config.port, env: config.env }, 'backend listening');
  // Report reachability once; /api/v1/health/ready keeps reporting it afterwards.
  pingDatabase(db, { timeoutMs: 10_000, logger }).then((ready) => {
    if (ready) logger.info('database reachable');
    else logger.warn('database not reachable; /api/v1/health/ready will return 503');
  });
});
const realtime = attachRealtimeServer(server, { config, db, logger });
const webhookWorker = startMetaWebhookWorker({ db, io: realtime.io, logger, config });
server.requestTimeout = 30_000;
server.headersTimeout = 20_000;

server.on('error', (error) => {
  logger.fatal({ err: error }, 'server failed to start');
  process.exit(1);
});

let shuttingDown = false;

/** Stops accepting connections, lets in-flight requests finish, then exits. */
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'shutting down');

  const forceExit = setTimeout(() => {
    logger.error('graceful shutdown timed out; forcing exit');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExit.unref();

  webhookWorker.stop();
  realtime.close(async () => {
    await db.end().catch((dbError) => {
      logger.error({ err: { code: dbError?.code } }, 'error closing database pool');
    });
    process.exit(0);
  });
  server.closeIdleConnections();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, 'unhandled promise rejection');
  shutdown('unhandledRejection');
});
