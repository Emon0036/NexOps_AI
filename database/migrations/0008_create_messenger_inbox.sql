-- Messenger connection, never asked for passwords, tokens or sensitive information. 

CREATE TABLE channels (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  platform ENUM('facebook_messenger') NOT NULL,
  status ENUM('connected', 'invalid', 'disconnected') NOT NULL DEFAULT 'connected',
  external_account_id VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  active_external_account_id VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin
    GENERATED ALWAYS AS (CASE WHEN status = 'disconnected' THEN NULL ELSE external_account_id END) STORED,
  display_name VARCHAR(160) NOT NULL,
  token_ciphertext VARBINARY(2048) NULL,
  token_nonce BINARY(12) NULL,
  token_auth_tag BINARY(16) NULL,
  token_key_version TINYINT UNSIGNED NOT NULL DEFAULT 1,
  last_synced_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_channels_business_id (business_id, id),
  UNIQUE KEY uq_channels_active_page (platform, active_external_account_id),
  KEY ix_channels_business_status (business_id, status),
  CONSTRAINT fk_channels_business FOREIGN KEY (business_id) REFERENCES businesses (id) ON DELETE RESTRICT,
  CONSTRAINT ck_channels_token_state CHECK (
    (status = 'disconnected' AND token_ciphertext IS NULL AND token_nonce IS NULL AND token_auth_tag IS NULL)
    OR (status <> 'disconnected' AND token_ciphertext IS NOT NULL AND token_nonce IS NOT NULL AND token_auth_tag IS NOT NULL)
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE channel_contacts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  channel_id BIGINT UNSIGNED NOT NULL,
  external_user_id VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  display_name VARCHAR(160) NOT NULL DEFAULT 'Messenger user',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_channel_contacts_external (business_id, channel_id, external_user_id),
  UNIQUE KEY uq_channel_contacts_id (business_id, channel_id, id),
  KEY ix_channel_contacts_business (business_id, id),
  CONSTRAINT fk_channel_contacts_channel FOREIGN KEY (business_id, channel_id)
    REFERENCES channels (business_id, id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE conversations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  channel_id BIGINT UNSIGNED NOT NULL,
  contact_id BIGINT UNSIGNED NOT NULL,
  external_conversation_id VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  status ENUM('open', 'pending', 'resolved') NOT NULL DEFAULT 'open',
  last_message_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_conversations_external (business_id, channel_id, external_conversation_id),
  UNIQUE KEY uq_conversations_business_id (business_id, id),
  KEY ix_conversations_business_status (business_id, status, last_message_at),
  CONSTRAINT fk_conversations_channel FOREIGN KEY (business_id, channel_id)
    REFERENCES channels (business_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_conversations_contact FOREIGN KEY (business_id, channel_id, contact_id)
    REFERENCES channel_contacts (business_id, channel_id, id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE messages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  conversation_id BIGINT UNSIGNED NOT NULL,
  external_message_id VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  client_request_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  direction ENUM('inbound', 'outbound') NOT NULL,
  message_text TEXT NOT NULL,
  sender_name VARCHAR(160) NULL,
  sent_at DATETIME(3) NOT NULL,
  delivery_status ENUM('received', 'pending', 'accepted', 'failed', 'unknown') NOT NULL,
  read_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_messages_external (business_id, conversation_id, external_message_id),
  UNIQUE KEY uq_messages_client_request (business_id, conversation_id, client_request_id),
  KEY ix_messages_business_conversation_time (business_id, conversation_id, sent_at, id),
  KEY ix_messages_unread (business_id, conversation_id, direction, read_at),
  CONSTRAINT fk_messages_conversation FOREIGN KEY (business_id, conversation_id)
    REFERENCES conversations (business_id, id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
