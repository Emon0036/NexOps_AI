-- Messenger delivery and read receipts (user decision 2026-12-13). Meta reports them as
-- watermarks: every Page message sent at or before that time was delivered, or seen. They only
-- ever move an outgoing reply forward: accepted -> delivered -> read.
ALTER TABLE messages
  MODIFY COLUMN delivery_status
    ENUM('received', 'pending', 'accepted', 'failed', 'unknown', 'delivered', 'read') NOT NULL;

-- Receipts use the same durable, deduplicated queue as messages. A receipt row has no message ID
-- or text; occurred_at holds Meta's watermark.
ALTER TABLE meta_webhook_events
  ADD COLUMN kind ENUM('message', 'delivery', 'read') NOT NULL DEFAULT 'message' AFTER channel_id;
