-- Phase 08 addendum: owner-enabled AI auto-pilot with guardrails (decided by the user 2026-12-12).

ALTER TABLE ai_settings
  ADD COLUMN autopilot_enabled BOOLEAN NOT NULL DEFAULT FALSE AFTER enabled,
  ADD CONSTRAINT ck_ai_settings_autopilot_needs_suggestions CHECK (autopilot_enabled = FALSE OR enabled = TRUE);

-- Who wrote an outgoing message: a person in the inbox, or the auto-pilot. NULL for history.
ALTER TABLE messages
  ADD COLUMN author_kind ENUM('person', 'ai_autopilot') NULL AFTER sender_name;

ALTER TABLE ai_usage
  MODIFY COLUMN kind ENUM('suggestion', 'test', 'autopilot') NOT NULL;

-- One row per customer message the auto-pilot considered. The unique key guarantees at most one
-- automatic reply per customer message, across retries and restarts. No message text is stored.
CREATE TABLE ai_autopilot_runs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  conversation_id BIGINT UNSIGNED NOT NULL,
  trigger_message_id BIGINT UNSIGNED NOT NULL,
  outcome ENUM('running', 'sent', 'handed_over', 'failed') NOT NULL DEFAULT 'running',
  reason VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NULL,
  reply_message_id BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_ai_autopilot_runs_trigger (business_id, trigger_message_id),
  KEY ix_ai_autopilot_runs_conversation (business_id, conversation_id, created_at),
  KEY ix_ai_autopilot_runs_business_time (business_id, outcome, created_at),
  CONSTRAINT fk_ai_autopilot_runs_conversation FOREIGN KEY (business_id, conversation_id)
    REFERENCES conversations (business_id, id) ON DELETE RESTRICT,
  CONSTRAINT ck_ai_autopilot_runs_reason CHECK (reason IS NULL OR reason REGEXP '^[a-z_]{1,40}$')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
