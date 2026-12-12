-- Per-business AI reply suggestion settings, curated knowledge and content-free usage for customer reply.

CREATE TABLE ai_settings (
  business_id BIGINT UNSIGNED NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  tone ENUM('friendly', 'formal') NOT NULL DEFAULT 'friendly',
  reply_language ENUM('match', 'bn', 'en') NOT NULL DEFAULT 'match',
  -- When and by whom the owner accepted that customer messages are sent to the AI provider.
  disclosure_accepted_at DATETIME(3) NULL,
  disclosure_accepted_by BIGINT UNSIGNED NULL,
  updated_by_user_id BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (business_id),
  CONSTRAINT fk_ai_settings_business FOREIGN KEY (business_id) REFERENCES businesses (id) ON DELETE RESTRICT,
  CONSTRAINT fk_ai_settings_disclosure_user FOREIGN KEY (disclosure_accepted_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_ai_settings_updated_by FOREIGN KEY (updated_by_user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT ck_ai_settings_enabled_needs_disclosure CHECK (enabled = FALSE OR disclosure_accepted_at IS NOT NULL)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ai_knowledge (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  kind ENUM('faq', 'policy') NOT NULL,
  title VARCHAR(160) NOT NULL,
  body VARCHAR(2000) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by_user_id BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_ai_knowledge_business_id (business_id, id),
  KEY ix_ai_knowledge_business_active (business_id, active, id),
  CONSTRAINT fk_ai_knowledge_business FOREIGN KEY (business_id) REFERENCES businesses (id) ON DELETE RESTRICT,
  CONSTRAINT fk_ai_knowledge_created_by FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Usage metrics only: never prompt, message or reply text.
CREATE TABLE ai_usage (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NULL,
  kind ENUM('suggestion', 'test') NOT NULL,
  outcome ENUM('ok', 'needs_human', 'rate_limited', 'timeout', 'invalid_response', 'model_unavailable', 'provider_error') NOT NULL,
  prompt_tokens INT UNSIGNED NULL,
  completion_tokens INT UNSIGNED NULL,
  latency_ms INT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_ai_usage_business_time (business_id, created_at),
  CONSTRAINT fk_ai_usage_business FOREIGN KEY (business_id) REFERENCES businesses (id) ON DELETE RESTRICT,
  CONSTRAINT fk_ai_usage_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
