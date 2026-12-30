const SENSITIVE_KEY = /pass|token|secret|cookie|authorization|hash|key/i;
const MAX_METADATA_KEYS = 20;
const MAX_STRING_LENGTH = 200;

/**
 * Keeps only small, non-sensitive scalar metadata. Keys that look sensitive are dropped, so a
 * caller mistake cannot write a password or token into the audit trail.
 * @param {Record<string, unknown> | undefined} metadata
 * @returns {Record<string, string | number | boolean | null> | null}
 */
export function sanitizeAuditMetadata(metadata) {
  if (!metadata || typeof metadata !== 'object') return null;
  const safe = {};
  for (const [key, value] of Object.entries(metadata).slice(0, MAX_METADATA_KEYS)) {
    if (SENSITIVE_KEY.test(key)) continue;
    if (value === null || typeof value === 'number' || typeof value === 'boolean') {
      safe[key] = value;
    } else if (typeof value === 'string') {
      safe[key] = value.slice(0, MAX_STRING_LENGTH);
    }
  }
  return Object.keys(safe).length > 0 ? safe : null;
}

/**
 * Appends one audit event.
 * @param {import('../../db/pool.js').PgPool | import('../../db/pool.js').PgConnection} db
 * @param {{
 *   action: string,
 *   resourceType: string,
 *   resourceId?: string | null,
 *   businessId?: string | null,
 *   actorUserId?: string | null,
 *   requestId?: string | null,
 *   metadata?: Record<string, unknown>,
 * }} event
 */
export async function insertAuditLog(db, event) {
  const metadata = sanitizeAuditMetadata(event.metadata);
  await db.execute(
    `INSERT INTO audit_logs
       (business_id, actor_user_id, action, resource_type, resource_id, request_id, safe_metadata)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      event.businessId ?? null,
      event.actorUserId ?? null,
      event.action,
      event.resourceType,
      event.resourceId ?? null,
      event.requestId ?? null,
      metadata === null ? null : JSON.stringify(metadata),
    ],
  );
}
