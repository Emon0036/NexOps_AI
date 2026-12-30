-- PostgreSQL port of the MySQL migration of the same name (NexOps MySQL -> Postgres/Neon).
-- Table/column/constraint names are unchanged. See reports/schema/NOTES.md for every
-- conversion decision. Recovery notes below are the original MySQL ones: Postgres DDL is
-- transactional, so with the ported migrator a failed file rolls back whole and can simply
-- be re-run after fixing the cause.

-- Persisted review for replies whose delivery Meta never confirmed. Before this, "I checked
-- in Meta" was browser-only state, so the warning returned on every reload and the unknown
-- row could never be reconciled with the copy Meta actually sent.
ALTER TABLE messages
  ADD COLUMN unknown_reviewed_at timestamptz NULL,
  ADD COLUMN unknown_reviewed_by bigint NULL,
  ADD CONSTRAINT fk_messages_unknown_reviewed_by
    FOREIGN KEY (unknown_reviewed_by) REFERENCES users (id) ON DELETE SET NULL;
CREATE INDEX ix_messages_unknown_review ON messages (business_id, conversation_id, delivery_status, unknown_reviewed_at);
