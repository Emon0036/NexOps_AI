-- Pending team invitations. There is no email delivery yet, so an invitation only takes effect
-- when a signed-in user whose account email matches accepts it: nobody is attached to a business
-- without their own consent. Owners are never invited (no ownership transfer yet).
CREATE TABLE business_invitations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  email VARCHAR(254) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  role ENUM('manager', 'agent', 'viewer') NOT NULL,
  status ENUM('pending', 'accepted', 'declined', 'revoked', 'expired') NOT NULL DEFAULT 'pending',
  invited_by_user_id BIGINT UNSIGNED NOT NULL,
  responded_by_user_id BIGINT UNSIGNED NULL,
  expires_at DATETIME(3) NOT NULL,
  responded_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  -- Non-NULL only while pending, so the unique key allows one open invitation per email and
  -- business but keeps any number of closed ones as history.
  pending_email VARCHAR(254) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin
    GENERATED ALWAYS AS (CASE WHEN status = 'pending' THEN email END) STORED,
  PRIMARY KEY (id),
  UNIQUE KEY uq_business_invitations_pending (business_id, pending_email),
  KEY ix_business_invitations_email_status (email, status),
  CONSTRAINT fk_business_invitations_business FOREIGN KEY (business_id) REFERENCES businesses (id) ON DELETE RESTRICT,
  CONSTRAINT fk_business_invitations_inviter FOREIGN KEY (invited_by_user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_business_invitations_responder FOREIGN KEY (responded_by_user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT ck_business_invitations_email_normalized CHECK (email = LOWER(TRIM(email)) AND email LIKE '%_@_%'),
  CONSTRAINT ck_business_invitations_response CHECK (
    (status IN ('accepted', 'declined')) = (responded_by_user_id IS NOT NULL AND responded_at IS NOT NULL)
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
