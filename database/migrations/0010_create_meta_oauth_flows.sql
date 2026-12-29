-- Phase 07B: owner self-service Meta OAuth. One row per started login. The state value is never
-- stored, only its SHA-256. A flow is bound to the business, the owner who started it and that
-- owner's session. The Pages Meta returned (with their Page tokens) are kept only AES-256-GCM
-- encrypted, only while the owner chooses one, and are scrubbed when the flow ends.
CREATE TABLE meta_oauth_flows (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  session_id BIGINT UNSIGNED NOT NULL,
  state_hash BINARY(32) NOT NULL,
  status ENUM('pending', 'exchanging', 'authorized', 'completed', 'declined', 'failed', 'expired') NOT NULL DEFAULT 'pending',
  pages_ciphertext MEDIUMBLOB NULL,
  pages_nonce BINARY(12) NULL,
  pages_auth_tag BINARY(16) NULL,
  pages_key_version TINYINT UNSIGNED NOT NULL DEFAULT 1,
  expires_at DATETIME(3) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_meta_oauth_flows_state (state_hash),
  UNIQUE KEY uq_meta_oauth_flows_business_id (business_id, id),
  KEY ix_meta_oauth_flows_expiry (expires_at),
  KEY ix_meta_oauth_flows_user (user_id, created_at),
  CONSTRAINT fk_meta_oauth_flows_business FOREIGN KEY (business_id) REFERENCES businesses (id) ON DELETE RESTRICT,
  CONSTRAINT fk_meta_oauth_flows_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_meta_oauth_flows_session FOREIGN KEY (session_id) REFERENCES sessions (id) ON DELETE CASCADE,
  CONSTRAINT ck_meta_oauth_flows_pages CHECK (
    (status = 'authorized' AND pages_ciphertext IS NOT NULL AND pages_nonce IS NOT NULL AND pages_auth_tag IS NOT NULL)
    OR (status <> 'authorized' AND pages_ciphertext IS NULL AND pages_nonce IS NULL AND pages_auth_tag IS NULL)
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

ALTER TABLE channels ADD COLUMN webhook_subscribed_at DATETIME(3) NULL AFTER last_synced_at;
