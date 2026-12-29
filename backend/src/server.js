import { startImports } from './modules/external/external.worker.js';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { countPendingMigrations } from './db/migrator.js';
import { createDatabasePool, pingDatabase } from './db/pool.js';
import { createLogger } from './shared/logger.js';
import { startMetaWebhookWorker } from './modules/webhooks/metaWebhook.worker.js';
import { startMessengerAutoScan } from './modules/messenger/messenger.autoscan.js';
import { attachRealtimeServer } from './realtime/socket.js';
import { startOrderNotifications } from './modules/operations/notifications.service.js';
import { createMailer } from './shared/mail/mailer.js';
import { startWebChatRetention } from './modules/webchat/webchat.retention.js';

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
const mailer = createMailer(config.mail, logger);
if (config.isProduction && !mailer.enabled)
  logger.warn('email is off: store customers cannot confirm addresses or reset passwords');
const app = createApp({ config, logger, db, mailer });

const server = app.listen(config.port, () => {
  logger.info({ port: config.port, env: config.env }, 'backend listening');
  // Report reachability once; /api/v1/health/ready keeps reporting it afterwards.
  pingDatabase(db, { timeoutMs: 10_000, logger }).then((ready) => {
    if (ready) {
      logger.info('database reachable');
      // Deploy order: back up, migrate, then start this build (docs/commerce/RELEASE_CHECKLIST.md).
      countPendingMigrations(db).then(
        (pending) => {
          if (pending)
            logger.error({ pending }, 'database schema is behind this build; run the migrations');
        },
        (error) => logger.warn({ code: error?.code }, 'database schema could not be checked'),
      );
    } else logger.warn('database not reachable; /api/v1/health/ready will return 503');
  });
});
const realtime = attachRealtimeServer(server, { config, db, logger });
const webhookWorker = startMetaWebhookWorker({ db, io: realtime.io, logger, config });
// Auto-scan fallback: Pages in auto mode are checked about once a minute even when webhooks
// are not subscribed/delivered. Pauses while a sleeping host (Render free) is asleep.
const messengerAutoScan = startMessengerAutoScan({ db, io: realtime.io, logger, config });
app.locals.realtime.io = realtime.io;
const imports = startImports(db, config, logger);
const orderEmails = startOrderNotifications({ db, config, mailer, logger });
const chatRetention = startWebChatRetention({ db, config, logger });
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
  messengerAutoScan.stop();
  imports.stop();
  orderEmails.stop();
  chatRetention.stop();
  realtime.close(async () => {
    await db.end().catch((dbError) => {
      logger.error({ err: { code: dbError?.code } }, 'error closing database pool');
    });
    process.exit(process.exitCode ?? 0);
  });
  server.closeIdleConnections();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
// Error-monitoring hook: both handlers log one fatal line (pino redacts secrets) and exit through
// the graceful path, so the process manager restarts a clean process. Point a log drain or an
// alert on `level >= 60` (fatal) at these lines; see docs/commerce/RELEASE_CHECKLIST.md.
process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, 'unhandled promise rejection');
  process.exitCode = 1;
  shutdown('unhandledRejection');
});
process.on('uncaughtException', (error) => {
  logger.fatal({ err: error }, 'uncaught exception');
  process.exitCode = 1;
  shutdown('uncaughtException');
});
