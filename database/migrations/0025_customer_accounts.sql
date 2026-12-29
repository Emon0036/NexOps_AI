-- Commerce 2.2 E01C: customer accounts. A shopper registers once per selling store (the store
-- business), whichever Facebook Page link brought them, so one account covers the whole shop.
-- These tables are deliberately separate from staff users/user_sessions and from the CRM
-- customers table: a customer account never grants staff access, and registering never claims
-- historical orders or CRM records by matching an email or phone number.
--
-- customer_sessions and customer_tokens keep only SHA-256 hashes of the random values sent to the
-- browser or by email. Tokens are single-use (used_at) and expire; a password reset revokes every
-- session of the account. One default address per account is enforced by a unique generated
-- column. Additive only: no existing table changes.
--
-- Recovery: MySQL DDL auto-commits, so a failure leaves the statements before it applied and
-- this file unrecorded. Check which tables exist (SHOW TABLES LIKE 'customer_%'), then either run
-- the remaining statements by hand in order and re-run the migrator, or drop only what this file
-- created, in this order: customer_addresses, customer_tokens, customer_sessions,
-- customer_accounts; then re-run the migrator.

CREATE TABLE customer_accounts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  email VARCHAR(254) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  email_verified_at DATETIME(3) NULL,
  password_hash VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name VARCHAR(160) NOT NULL,
  phone VARCHAR(16) NULL,
  status ENUM('active', 'disabled') NOT NULL DEFAULT 'active',
  password_changed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  last_login_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_customer_accounts_email (business_id, email),
  UNIQUE KEY uq_customer_accounts_business_id (business_id, id),
  CONSTRAINT fk_customer_accounts_store FOREIGN KEY (business_id) REFERENCES storefronts (business_id) ON DELETE RESTRICT,
  CONSTRAINT ck_customer_accounts_email_normalized CHECK (email = LOWER(TRIM(email)) AND email LIKE '%_@_%')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE customer_sessions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  account_id BIGINT UNSIGNED NOT NULL,
  token_hash BINARY(32) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  last_seen_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_at DATETIME(3) NOT NULL,
  revoked_at DATETIME(3) NULL,
  revoked_reason ENUM('logout', 'password_changed', 'password_reset', 'email_changed', 'expired') NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_customer_sessions_token (token_hash),
  KEY ix_customer_sessions_account (business_id, account_id, revoked_at),
  CONSTRAINT fk_customer_sessions_account FOREIGN KEY (business_id, account_id) REFERENCES customer_accounts (business_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE customer_tokens (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  account_id BIGINT UNSIGNED NOT NULL,
  purpose ENUM('verify_email', 'reset_password', 'change_email') NOT NULL,
  token_hash BINARY(32) NOT NULL,
  new_email VARCHAR(254) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  expires_at DATETIME(3) NOT NULL,
  used_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_customer_tokens_hash (token_hash),
  KEY ix_customer_tokens_account (business_id, account_id, purpose, used_at),
  CONSTRAINT fk_customer_tokens_account FOREIGN KEY (business_id, account_id) REFERENCES customer_accounts (business_id, id) ON DELETE CASCADE,
  CONSTRAINT ck_customer_tokens_new_email CHECK ((purpose = 'change_email') = (new_email IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE customer_addresses (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  account_id BIGINT UNSIGNED NOT NULL,
  label VARCHAR(40) NULL,
  recipient_name VARCHAR(160) NOT NULL,
  phone VARCHAR(16) NOT NULL,
  line VARCHAR(300) NOT NULL,
  area VARCHAR(120) NULL,
  city VARCHAR(80) NOT NULL,
  is_default TINYINT(1) NOT NULL DEFAULT 0,
  default_account_id BIGINT UNSIGNED AS (IF(is_default = 1, account_id, NULL)) STORED,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_customer_addresses_default (default_account_id),
  KEY ix_customer_addresses_account (business_id, account_id),
  -- RESTRICT, not CASCADE: MySQL refuses a cascading key on a base column of a stored generated
  -- column (default_account_id). Accounts are never deleted implicitly.
  CONSTRAINT fk_customer_addresses_account FOREIGN KEY (business_id, account_id) REFERENCES customer_accounts (business_id, id) ON DELETE RESTRICT,
  CONSTRAINT ck_customer_addresses_default CHECK (is_default IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
