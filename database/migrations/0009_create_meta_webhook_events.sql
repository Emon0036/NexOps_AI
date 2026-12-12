CREATE TABLE meta_webhook_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  channel_id BIGINT UNSIGNED NOT NULL,
  event_key BINARY(32) NOT NULL,
  page_id VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  contact_external_id VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  provider_message_id VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  message_text TEXT NULL,
  occurred_at DATETIME(3) NOT NULL,
  is_echo BOOLEAN NOT NULL DEFAULT FALSE,
  status ENUM('pending', 'processing', 'processed', 'ignored', 'failed') NOT NULL DEFAULT 'pending',
  attempt_count TINYINT UNSIGNED NOT NULL DEFAULT 0,
  available_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  lease_expires_at DATETIME(3) NULL,
  last_error_code VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  processed_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_meta_webhook_events_key (event_key),
  KEY ix_meta_webhook_events_queue (status, available_at, lease_expires_at, id),
  KEY ix_meta_webhook_events_tenant (business_id, channel_id, id),
  CONSTRAINT fk_meta_webhook_events_channel FOREIGN KEY (business_id, channel_id)
    REFERENCES channels (business_id, id) ON DELETE RESTRICT,
  CONSTRAINT ck_meta_webhook_events_error_code CHECK (
    last_error_code IS NULL OR last_error_code REGEXP '^[A-Z0-9_]{1,64}$'
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
