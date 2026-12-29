-- Commerce E04: website customer chat (AI answers plus human support) and an atomic AI quota.
-- Additive only. Website chats use their own tables, not channels/conversations/messages, so a
-- website message can never reach the Meta Send API and Messenger auto-pilot and receipts are
-- untouched. Chats hold no customer name, phone or email fields; they are deleted after
-- WEB_CHAT_RETENTION_DAYS of inactivity, by staff, or by the customer.
--
-- Recovery: MySQL DDL auto-commits, so a failure leaves the statements before it applied and
-- this file unrecorded. Check which objects exist (SHOW TABLES, SHOW CREATE TABLE ai_usage),
-- run the remaining statements by hand in order, then re-run the migrator, or drop only the
-- objects this file created (web_chat_messages, web_chat_sessions, ai_quota_days) and restore
-- the ai_usage.kind ENUM without 'storefront' (only if no row uses it), then re-run it.

ALTER TABLE ai_usage
  MODIFY COLUMN kind ENUM('suggestion', 'test', 'autopilot', 'assistant', 'storefront') NOT NULL;

-- One counter per business, UTC day and scope. A provider call first reserves a unit with a
-- conditional UPDATE (used < limit), so parallel requests can never exceed the daily limit.
-- 'all' is the shared business limit; 'storefront' is the public chat's own share of it.
CREATE TABLE ai_quota_days (
  business_id BIGINT UNSIGNED NOT NULL,
  day DATE NOT NULL,
  scope ENUM('all', 'storefront') NOT NULL,
  used INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (business_id, day, scope),
  CONSTRAINT fk_ai_quota_days_business FOREIGN KEY (business_id) REFERENCES businesses (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- A guest chat. The visitor holds a random token; only its SHA-256 is stored.
-- status: ai (the assistant answers), waiting (asked for a person), human (staff took over),
-- closed (ended by staff; a new customer message reopens it as waiting).
CREATE TABLE web_chat_sessions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  status ENUM('ai', 'waiting', 'human', 'closed') NOT NULL DEFAULT 'ai',
  customer_messages SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  staff_unread SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  last_message_at DATETIME(3) NULL,
  last_preview VARCHAR(160) NULL,
  handoff_at DATETIME(3) NULL,
  assigned_user_id BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_web_chat_sessions_token (token_hash),
  UNIQUE KEY uq_web_chat_sessions_business_id (business_id, id),
  KEY ix_web_chat_sessions_inbox (business_id, status, last_message_at),
  KEY ix_web_chat_sessions_retention (updated_at),
  CONSTRAINT fk_web_chat_sessions_business FOREIGN KEY (business_id) REFERENCES businesses (id) ON DELETE RESTRICT,
  CONSTRAINT fk_web_chat_sessions_assigned FOREIGN KEY (assigned_user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT ck_web_chat_sessions_token CHECK (REGEXP_LIKE(token_hash, '^[0-9a-f]{64}$', 'c'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Messages of a guest chat. client_message_id makes a resent customer or staff message (retry,
-- double tap, flaky network) a replay instead of a duplicate; reply_to_id allows one assistant
-- (or fallback) answer per customer message. cards holds validated product slugs and
-- an optional add-to-cart proposal (never prices: those are read live when shown).
CREATE TABLE web_chat_messages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  session_id BIGINT UNSIGNED NOT NULL,
  author ENUM('customer', 'ai', 'staff', 'system') NOT NULL,
  body TEXT NOT NULL,
  client_message_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  reply_to_id BIGINT UNSIGNED NULL,
  cards JSON NULL,
  staff_user_id BIGINT UNSIGNED NULL,
  staff_name VARCHAR(160) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_web_chat_messages_client (session_id, client_message_id),
  UNIQUE KEY uq_web_chat_messages_reply (session_id, reply_to_id),
  KEY ix_web_chat_messages_session (business_id, session_id, id),
  CONSTRAINT fk_web_chat_messages_session FOREIGN KEY (business_id, session_id)
    REFERENCES web_chat_sessions (business_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_web_chat_messages_staff FOREIGN KEY (staff_user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT ck_web_chat_messages_body CHECK (CHAR_LENGTH(body) BETWEEN 1 AND 2000),
  CONSTRAINT ck_web_chat_messages_reply CHECK (reply_to_id IS NULL OR author IN ('ai', 'system'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
