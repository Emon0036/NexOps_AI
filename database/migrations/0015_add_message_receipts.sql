-- PostgreSQL port of the MySQL migration of the same name (NexOps MySQL -> Postgres/Neon).
-- Table/column/constraint names are unchanged. See reports/schema/NOTES.md for every
-- conversion decision. Recovery notes below are the original MySQL ones: Postgres DDL is
-- transactional, so with the ported migrator a failed file rolls back whole and can simply
-- be re-run after fixing the cause.

-- Messenger delivery and read receipts (user decision 2026-12-13). Meta reports them as
-- watermarks: every Page message sent at or before that time was delivered, or seen. They only
-- ever move an outgoing reply forward: accepted -> delivered -> read.
ALTER TABLE messages
  DROP CONSTRAINT ck_messages_delivery_status;
ALTER TABLE messages ALTER COLUMN delivery_status TYPE varchar(9);
ALTER TABLE messages ADD CONSTRAINT ck_messages_delivery_status CHECK (delivery_status IN ('received', 'pending', 'accepted', 'failed', 'unknown', 'delivered', 'read'));

-- Receipts use the same durable, deduplicated queue as messages. A receipt row has no message ID
-- or text; occurred_at holds Meta's watermark.
ALTER TABLE meta_webhook_events
  ADD COLUMN kind varchar(8) CONSTRAINT ck_meta_webhook_events_kind CHECK (kind IN ('message', 'delivery', 'read')) NOT NULL DEFAULT 'message';
