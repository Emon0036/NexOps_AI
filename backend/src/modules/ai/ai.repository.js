import { grantIsEffective, linkIsEffective } from '../storefront/listingRules.js';

/**
 * AI data access. Every query is scoped by business_id from the verified membership.
 */

export async function findSettings(db, businessId, { forUpdate = false } = {}) {
  const [rows] = await db.execute(
    `SELECT enabled, autopilot_enabled, tone, reply_language, disclosure_accepted_at
       FROM ai_settings WHERE business_id=?${forUpdate ? ' FOR UPDATE' : ''}`,
    [businessId],
  );
  return rows[0] ?? null;
}

export async function saveSettings(conn, businessId, userId, settings) {
  await conn.execute(
    `INSERT INTO ai_settings
       (business_id, enabled, autopilot_enabled, tone, reply_language, disclosure_accepted_at,
        disclosure_accepted_by, updated_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (business_id) DO UPDATE SET enabled=EXCLUDED.enabled,
       autopilot_enabled=EXCLUDED.autopilot_enabled,
       tone=EXCLUDED.tone,
       reply_language=EXCLUDED.reply_language,
       disclosure_accepted_at=COALESCE(ai_settings.disclosure_accepted_at,
                                         EXCLUDED.disclosure_accepted_at),
       disclosure_accepted_by=COALESCE(ai_settings.disclosure_accepted_by,
                                         EXCLUDED.disclosure_accepted_by),
       updated_by_user_id=EXCLUDED.updated_by_user_id`,
    [
      businessId,
      settings.enabled,
      settings.autopilot,
      settings.tone,
      settings.replyLanguage,
      settings.disclosureAcceptedAt,
      settings.disclosureAcceptedBy ?? null,
      userId,
    ],
  );
}

const KNOWLEDGE_COLUMNS = 'id, kind, title, body, active, channel_id, updated_at';

export async function channelExists(db, businessId, channelId) {
  const [rows] = await db.execute('SELECT 1 FROM channels WHERE business_id=? AND id=?', [
    businessId,
    channelId,
  ]);
  return rows.length > 0;
}

export async function listKnowledge(db, businessId) {
  const [rows] = await db.execute(
    `SELECT ${KNOWLEDGE_COLUMNS} FROM ai_knowledge WHERE business_id=? ORDER BY id`,
    [businessId],
  );
  return rows;
}

export async function countKnowledge(conn, businessId) {
  // Postgres rejects FOR UPDATE with an aggregate, and row locks alone would not stop a
  // concurrent insert (phantom), so serialise knowledge creation on the business row
  // for the rest of the caller's transaction, then count.
  await conn.execute('SELECT id FROM businesses WHERE id=? FOR UPDATE', [businessId]);
  const [[row]] = await conn.execute(
    'SELECT COUNT(*) AS count FROM ai_knowledge WHERE business_id=?',
    [businessId],
  );
  return Number(row.count);
}

export async function insertKnowledge(conn, businessId, userId, entry) {
  const [result] = await conn.execute(
    `INSERT INTO ai_knowledge
       (business_id, kind, title, body, active, channel_id, created_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    [
      businessId,
      entry.kind,
      entry.title,
      entry.body,
      entry.active,
      entry.channelId ?? null,
      userId,
    ],
  );
  return String(result.insertId);
}

export async function findKnowledge(db, businessId, id) {
  const [rows] = await db.execute(
    `SELECT ${KNOWLEDGE_COLUMNS} FROM ai_knowledge WHERE business_id=? AND id=?`,
    [businessId, id],
  );
  return rows[0] ?? null;
}

export async function updateKnowledge(db, businessId, id, entry) {
  const [result] = await db.execute(
    `UPDATE ai_knowledge SET kind=?, title=?, body=?, active=?, channel_id=?
      WHERE business_id=? AND id=?`,
    [entry.kind, entry.title, entry.body, entry.active, entry.channelId ?? null, businessId, id],
  );
  return result.affectedRows > 0;
}

export async function deleteKnowledge(db, businessId, id) {
  const [result] = await db.execute('DELETE FROM ai_knowledge WHERE business_id=? AND id=?', [
    businessId,
    id,
  ]);
  return result.affectedRows > 0;
}

// --- Context retrieval: only the fields a reply needs. ---

export async function businessProfile(db, businessId) {
  const [rows] = await db.execute('SELECT name, currency FROM businesses WHERE id=?', [businessId]);
  return rows[0] ?? null;
}

/** Shared entries, plus those of one Page when its conversation is being answered. */
export async function activeKnowledge(db, businessId, limit, channelId = null) {
  const [rows] = await db.execute(
    `SELECT id, kind, title, body FROM ai_knowledge
      WHERE business_id=? AND active=TRUE AND (channel_id IS NULL OR channel_id=?)
      ORDER BY kind DESC, id LIMIT ?`,
    [businessId, channelId, String(limit)],
  );
  return rows;
}

/**
 * The selling store a Page promotes right now, or null. The link is checked at use: same owner on
 * both businesses, Page connected, verification not expired, store published.
 */
export async function promotedStore(db, businessId, channelId) {
  const [rows] = await db.execute(
    `SELECT k.store_business_id, k.ref_slug, k.ai_whole_store,
            k.default_collection_id, s.slug, b.currency
       FROM store_page_links k
       JOIN storefronts s ON s.business_id = k.store_business_id AND s.status = 'published'
       JOIN businesses b ON b.id = k.store_business_id AND b.status = 'active'
      WHERE k.channel_business_id = ? AND k.active_channel_id = ? AND ${linkIsEffective('k')}`,
    [businessId, channelId],
  );
  return rows[0] ?? null;
}

/**
 * Visible collections of a store that have something a shopper can buy now. With `onlyId` just
 * that collection, or none when it is hidden or empty.
 */
export async function linkableCollections(db, storeBusinessId, { onlyId } = {}) {
  const [rows] = await db.execute(
    `SELECT c.slug, c.name FROM collections c
      WHERE c.business_id = ? AND c.visible = TRUE${onlyId ? ' AND c.id = ?' : ''} AND EXISTS (
        SELECT 1 FROM collection_listings cl
          JOIN store_listings l ON l.store_business_id = cl.business_id AND l.id = cl.listing_id
          JOIN products p ON p.business_id = l.source_business_id AND p.id = l.product_id
         WHERE cl.business_id = c.business_id AND cl.collection_id = c.id
           AND p.status = 'active' AND p.stock_qty > 0
           AND ((l.source_business_id = l.store_business_id AND p.storefront_visible = TRUE)
                OR (l.published = TRUE AND ${grantIsEffective('l')})))
      ORDER BY c.position, c.name, c.id LIMIT 10`,
    onlyId ? [storeBusinessId, onlyId] : [storeBusinessId],
  );
  return rows;
}

/** The published store address, or null: product links are offered only for a live store. */
export async function publishedStoreSlug(db, businessId) {
  const [rows] = await db.execute(
    `SELECT s.slug FROM storefronts s JOIN businesses b ON b.id=s.business_id AND b.status='active'
      WHERE s.business_id=? AND s.status='published'`,
    [businessId],
  );
  return rows[0]?.slug ?? null;
}

export async function activeProducts(db, businessId, limit) {
  const [rows] = await db.execute(
    `SELECT id, name, sku, category, price, stock_qty, low_stock_at, slug, storefront_visible FROM products
      WHERE business_id=? AND status='active' ORDER BY name, id LIMIT ?`,
    [businessId, String(limit)],
  );
  return rows;
}

/** The Page (channel) a conversation belongs to, or null when it is not this business's. */
export async function conversationChannel(db, businessId, conversationId) {
  const [rows] = await db.execute(
    'SELECT channel_id FROM conversations WHERE business_id=? AND id=?',
    [businessId, conversationId],
  );
  return rows[0] ? String(rows[0].channel_id) : null;
}

export async function recentMessages(db, businessId, conversationId, limit) {
  const [rows] = await db.execute(
    `SELECT direction, message_text, sent_at FROM messages
      WHERE business_id=? AND conversation_id=?
      ORDER BY sent_at DESC, id DESC LIMIT ?`,
    [businessId, conversationId, String(limit)],
  );
  return rows.reverse();
}

// --- Usage metrics (no content). ---

export async function usageSince(db, businessId, since) {
  const [[row]] = await db.execute(
    'SELECT COUNT(*) AS count FROM ai_usage WHERE business_id=? AND created_at>=?',
    [businessId, since],
  );
  return Number(row.count);
}

export async function recordUsage(db, usage) {
  await db.execute(
    `INSERT INTO ai_usage
       (business_id, user_id, kind, outcome, prompt_tokens, completion_tokens, latency_ms)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      usage.businessId,
      usage.userId,
      usage.kind,
      usage.outcome,
      usage.promptTokens ?? null,
      usage.completionTokens ?? null,
      usage.latencyMs,
    ],
  );
}

export async function usageSummary(db, businessId, since) {
  const [rows] = await db.execute(
    `SELECT outcome, COUNT(*) AS count FROM ai_usage
      WHERE business_id=? AND created_at>=? GROUP BY outcome`,
    [businessId, since],
  );
  return rows;
}

// --- Auto-pilot runs (no message text). ---

export async function latestMessage(db, businessId, conversationId) {
  const [rows] = await db.execute(
    `SELECT id, direction, sent_at FROM messages
      WHERE business_id=? AND conversation_id=?
      ORDER BY sent_at DESC, id DESC LIMIT 1`,
    [businessId, conversationId],
  );
  return rows[0] ?? null;
}

/** Claims the single run for a customer message; false when one already exists. */
export async function claimAutopilotRun(db, businessId, conversationId, triggerMessageId) {
  const [result] = await db.execute(
    `INSERT INTO ai_autopilot_runs (business_id, conversation_id, trigger_message_id)
     VALUES (?, ?, ?)
     ON CONFLICT (business_id, trigger_message_id) DO NOTHING RETURNING id`,
    [businessId, conversationId, triggerMessageId],
  );
  return result.affectedRows === 1 ? String(result.insertId) : null;
}

export async function finishAutopilotRun(db, businessId, runId, outcome, reason, replyMessageId) {
  await db.execute(
    `UPDATE ai_autopilot_runs SET outcome=?, reason=?, reply_message_id=?
      WHERE business_id=? AND id=?`,
    [outcome, reason ?? null, replyMessageId ?? null, businessId, runId],
  );
}

export async function autopilotSentSince(db, businessId, since, conversationId) {
  const [[row]] = await db.execute(
    `SELECT COUNT(*) AS count FROM ai_autopilot_runs
      WHERE business_id=? AND outcome='sent' AND created_at>=?${conversationId ? ' AND conversation_id=?' : ''}`,
    conversationId ? [businessId, since, conversationId] : [businessId, since],
  );
  return Number(row.count);
}

// --- Owner inventory assistant: read-only, tenant-scoped, no costs and no people. ---

export async function inventoryTotals(db, businessId) {
  const [[row]] = await db.execute(
    `SELECT COUNT(*) AS products, COALESCE(SUM(stock_qty),0) AS units,
            COUNT(*) FILTER (WHERE stock_qty=0) AS out_of_stock,
            COUNT(*) FILTER (WHERE stock_qty>0 AND stock_qty<=low_stock_at) AS low_stock
       FROM products WHERE business_id=? AND status='active'`,
    [businessId],
  );
  return row;
}

export async function inventoryByCategory(db, businessId, limit) {
  const [rows] = await db.execute(
    `SELECT COALESCE(category,'') AS category, COUNT(*) AS products,
            COALESCE(SUM(stock_qty),0) AS units
       FROM products WHERE business_id=? AND status='active'
      GROUP BY COALESCE(category,'') ORDER BY units DESC, category LIMIT ?`,
    [businessId, String(limit)],
  );
  return rows;
}

export async function inventoryAlertProducts(db, businessId, limit) {
  const [rows] = await db.execute(
    `SELECT id, name, sku, category, price, stock_qty, low_stock_at FROM products
      WHERE business_id=? AND status='active' AND stock_qty<=low_stock_at
      ORDER BY stock_qty ASC, name, id LIMIT ?`,
    [businessId, String(limit)],
  );
  return rows;
}

export async function recentStockMovements(db, businessId, limit, days) {
  const [rows] = await db.execute(
    `SELECT m.product_id, p.name, m.delta_qty, m.created_at
       FROM inventory_movements m
       JOIN products p ON p.id=m.product_id AND p.business_id=m.business_id
      WHERE m.business_id=? AND m.created_at >= clock_timestamp() - make_interval(days => ?)
      ORDER BY m.id DESC LIMIT ?`,
    [businessId, String(days), String(limit)],
  );
  return rows;
}

// --- Atomic daily quota (Commerce E04). ---

/**
 * Reserves one unit of a business's daily AI budget, atomically: the conditional UPDATE only
 * succeeds while used < limit, so parallel callers can never exceed it. The first reservation of
 * a day seeds the counter from that day's usage rows, so calls made before this counter existed
 * still count. A reservation is spent whatever the outcome, like a usage row.
 * @param {import('../../db/pool.js').PgPool | import('../../db/pool.js').PgConnection} db
 * @param {{ businessId: string, day: string, since: Date, scope: 'all'|'storefront', limit: number }} input
 * @returns {Promise<boolean>} false when the limit is reached
 */
export async function reserveQuota(db, { businessId, day, since, scope, limit }) {
  const take = async () => {
    const [result] = await db.execute(
      `UPDATE ai_quota_days SET used=used+1
        WHERE business_id=? AND day=? AND scope=? AND used<?`,
      [businessId, day, scope, limit],
    );
    return result.affectedRows === 1;
  };
  if (await take()) return true;
  await db.execute(
    `INSERT INTO ai_quota_days (business_id, day, scope, used)
     SELECT ?, ?, ?, COUNT(*) FROM ai_usage
      WHERE business_id=? AND created_at>=?${scope === 'storefront' ? " AND kind='storefront'" : ''}
     ON CONFLICT (business_id, day, scope) DO NOTHING`,
    [businessId, day, scope, businessId, since],
  );
  return take();
}
