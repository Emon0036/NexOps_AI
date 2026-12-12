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
     ON DUPLICATE KEY UPDATE enabled=VALUES(enabled), autopilot_enabled=VALUES(autopilot_enabled),
       tone=VALUES(tone),
       reply_language=VALUES(reply_language),
       disclosure_accepted_at=COALESCE(disclosure_accepted_at, VALUES(disclosure_accepted_at)),
       disclosure_accepted_by=COALESCE(disclosure_accepted_by, VALUES(disclosure_accepted_by)),
       updated_by_user_id=VALUES(updated_by_user_id)`,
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

const KNOWLEDGE_COLUMNS = 'id, kind, title, body, active, updated_at';

export async function listKnowledge(db, businessId) {
  const [rows] = await db.execute(
    `SELECT ${KNOWLEDGE_COLUMNS} FROM ai_knowledge WHERE business_id=? ORDER BY id`,
    [businessId],
  );
  return rows;
}

export async function countKnowledge(conn, businessId) {
  const [[row]] = await conn.execute(
    'SELECT COUNT(*) AS count FROM ai_knowledge WHERE business_id=? FOR UPDATE',
    [businessId],
  );
  return Number(row.count);
}

export async function insertKnowledge(conn, businessId, userId, entry) {
  const [result] = await conn.execute(
    `INSERT INTO ai_knowledge (business_id, kind, title, body, active, created_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [businessId, entry.kind, entry.title, entry.body, entry.active, userId],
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
    `UPDATE ai_knowledge SET kind=?, title=?, body=?, active=? WHERE business_id=? AND id=?`,
    [entry.kind, entry.title, entry.body, entry.active, businessId, id],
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

export async function activeKnowledge(db, businessId, limit) {
  const [rows] = await db.execute(
    `SELECT id, kind, title, body FROM ai_knowledge
      WHERE business_id=? AND active=TRUE ORDER BY kind DESC, id LIMIT ?`,
    [businessId, String(limit)],
  );
  return rows;
}

export async function activeProducts(db, businessId, limit) {
  const [rows] = await db.execute(
    `SELECT id, name, sku, category, price, stock_qty, low_stock_at FROM products
      WHERE business_id=? AND status='active' ORDER BY name, id LIMIT ?`,
    [businessId, String(limit)],
  );
  return rows;
}

export async function conversationExists(db, businessId, conversationId) {
  const [rows] = await db.execute('SELECT id FROM conversations WHERE business_id=? AND id=?', [
    businessId,
    conversationId,
  ]);
  return rows.length > 0;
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
    `INSERT IGNORE INTO ai_autopilot_runs (business_id, conversation_id, trigger_message_id)
     VALUES (?, ?, ?)`,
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
            COALESCE(SUM(stock_qty=0),0) AS out_of_stock,
            COALESCE(SUM(stock_qty>0 AND stock_qty<=low_stock_at),0) AS low_stock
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
    `SELECT m.product_id, p.name, m.delta_qty, m.reason, m.created_at
       FROM inventory_movements m
       JOIN products p ON p.id=m.product_id AND p.business_id=m.business_id
      WHERE m.business_id=? AND m.created_at >= UTC_TIMESTAMP(3) - INTERVAL ? DAY
      ORDER BY m.id DESC LIMIT ?`,
    [businessId, String(days), String(limit)],
  );
  return rows;
}
