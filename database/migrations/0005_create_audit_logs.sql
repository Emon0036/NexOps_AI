-- Append-only security/audit trail. business_id is NULL for account-level events.
-- safe_metadata must never have any passwords, tokens, message bodies or any other sensitive info.
CREATE TABLE audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NULL,
  actor_user_id BIGINT UNSIGNED NULL,
  action VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  resource_type VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  resource_id VARCHAR(64) NULL,
  request_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  safe_metadata JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_audit_logs_business_created (business_id, created_at),
  KEY ix_audit_logs_actor_created (actor_user_id, created_at),
  CONSTRAINT fk_audit_logs_business FOREIGN KEY (business_id) REFERENCES businesses (id) ON DELETE RESTRICT,
  CONSTRAINT fk_audit_logs_actor FOREIGN KEY (actor_user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT ck_audit_logs_action CHECK (REGEXP_LIKE(action, '^[a-z][a-z0-9_.]*$', 'c')),
  CONSTRAINT ck_audit_logs_metadata_object CHECK (
    safe_metadata IS NULL OR JSON_TYPE(safe_metadata) = 'OBJECT'
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
