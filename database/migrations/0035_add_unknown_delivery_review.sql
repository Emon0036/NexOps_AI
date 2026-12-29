-- Persisted review for replies whose delivery Meta never confirmed. Before this, "I checked
-- in Meta" was browser-only state, so the warning returned on every reload and the unknown
-- row could never be reconciled with the copy Meta actually sent.
ALTER TABLE messages
  ADD COLUMN unknown_reviewed_at DATETIME(3) NULL AFTER read_at,
  ADD COLUMN unknown_reviewed_by BIGINT UNSIGNED NULL AFTER unknown_reviewed_at,
  ADD KEY ix_messages_unknown_review (business_id, conversation_id, delivery_status, unknown_reviewed_at),
  ADD CONSTRAINT fk_messages_unknown_reviewed_by
    FOREIGN KEY (unknown_reviewed_by) REFERENCES users (id) ON DELETE SET NULL;
