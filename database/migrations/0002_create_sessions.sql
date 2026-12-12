-- Refresh-token sessions. Only SHA-256 hashes of the opaque refresh tokens are stored.
-- Replay detection: on rotation the old hash moves to previous_token_hash; presenting a token
-- that matches previous_token_hash means it was reused, and the session is revoked.
CREATE TABLE sessions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  refresh_token_hash BINARY(32) NOT NULL,
  previous_token_hash BINARY(32) NULL,
  expires_at DATETIME(3) NOT NULL,
  rotated_at DATETIME(3) NULL,
  revoked_at DATETIME(3) NULL,
  revoked_reason ENUM('logout', 'password_change', 'replay_detected', 'user_disabled') NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_sessions_refresh_token_hash (refresh_token_hash),
  UNIQUE KEY uq_sessions_previous_token_hash (previous_token_hash),
  KEY ix_sessions_user_active (user_id, revoked_at, expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT ck_sessions_revocation CHECK ((revoked_at IS NULL) = (revoked_reason IS NULL)),
  CONSTRAINT ck_sessions_token_rotated CHECK (
    previous_token_hash IS NULL OR previous_token_hash <> refresh_token_hash
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
