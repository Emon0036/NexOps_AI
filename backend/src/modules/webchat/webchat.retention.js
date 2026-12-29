import { purgeOperationalData } from '../../db/retention.js';
import { purgeExpiredChats } from './webchat.service.js';

const INTERVAL_MS = 60 * 60 * 1000;

/**
 * Deletes website chats with no activity for WEB_CHAT_RETENTION_DAYS, and prunes handled Meta
 * webhook events and old sessions (db/retention.js): once shortly after start, then hourly.
 * Failures are logged and retried at the next run.
 */
export function startWebChatRetention({ db, config, logger, intervalMs = INTERVAL_MS }) {
  let running = false;
  async function run() {
    if (running) return;
    running = true;
    try {
      const deleted = await purgeExpiredChats(db, config);
      if (deleted > 0) logger.info({ deleted }, 'expired website chats deleted');
      const pruned = await purgeOperationalData(db);
      if (Object.values(pruned).some((n) => n > 0)) logger.info(pruned, 'retention cleanup');
    } catch (error) {
      logger.warn({ code: error?.code ?? 'CHAT_RETENTION_FAILED' }, 'website chat cleanup failed');
    } finally {
      running = false;
    }
  }
  const first = setTimeout(run, 30_000);
  const timer = setInterval(run, intervalMs);
  first.unref();
  timer.unref();
  return {
    stop() {
      clearTimeout(first);
      clearInterval(timer);
    },
  };
}
