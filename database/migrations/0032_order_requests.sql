-- Commerce 2.2 E07: customer cancellation and return requests, part refunds, order emails.
-- Additive. The only rows changed are orders already recorded as refunded in full.
--   orders.refunded_amount                 money staff recorded as given back so far; equals the
--                                          total once payment_status is 'refunded'
--   order_events.amount                    the money a refund event gave back
--   storefronts.return_window_days         days after delivery a signed-in customer may ask to
--                                          return items; 0 turns online return requests off
--   customer_accounts.notify_*             which order emails the customer wants
--   order_requests / order_request_items   what a customer asked for and what staff decided. A
--                                          request never changes stock or the order by itself.
--                                          active_order_id allows one unfinished request per order
--   order_notifications                    order emails to send, one row per order and event, so
--                                          an event can never be mailed twice. No address or text
--                                          is stored; both are read when the email is sent.
--
-- Recovery: MySQL DDL auto-commits per statement. If this file fails part-way, drop
-- order_notifications, order_request_items and order_requests if they exist, then whichever of the
-- new columns and constraints exist, and re-run the file.
-- Rollback after success: see docs/commerce/RUNBOOK.md (0032).

ALTER TABLE orders
  ADD COLUMN refunded_amount DECIMAL(12,2) UNSIGNED NOT NULL DEFAULT 0;

UPDATE orders SET refunded_amount = total, updated_at = updated_at WHERE payment_status = 'refunded';

ALTER TABLE orders
  ADD CONSTRAINT ck_orders_refunded CHECK (refunded_amount <= total);

ALTER TABLE order_events
  ADD COLUMN amount DECIMAL(12,2) UNSIGNED NULL;

ALTER TABLE storefronts
  ADD COLUMN return_window_days SMALLINT UNSIGNED NOT NULL DEFAULT 7;

ALTER TABLE customer_accounts
  ADD COLUMN notify_order_updates BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN notify_request_updates BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE order_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  order_id BIGINT UNSIGNED NOT NULL,
  customer_account_id BIGINT UNSIGNED NULL,
  kind ENUM('cancel', 'return') NOT NULL,
  status ENUM('open', 'approved', 'declined', 'withdrawn', 'received') NOT NULL DEFAULT 'open',
  reason VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  note VARCHAR(500) NULL,
  decision_note VARCHAR(300) NULL,
  decided_by_user_id BIGINT UNSIGNED NULL,
  decided_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  active_order_id BIGINT UNSIGNED GENERATED ALWAYS AS (
    CASE WHEN status = 'open' OR (kind = 'return' AND status = 'approved') THEN order_id END
  ) STORED,
  PRIMARY KEY (id),
  UNIQUE KEY uq_order_requests_active (active_order_id),
  KEY ix_order_requests_order (business_id, order_id, id),
  KEY ix_order_requests_account (business_id, customer_account_id),
  CONSTRAINT fk_order_requests_order FOREIGN KEY (business_id, order_id)
    REFERENCES orders (business_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_order_requests_account FOREIGN KEY (business_id, customer_account_id)
    REFERENCES customer_accounts (business_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_order_requests_decider FOREIGN KEY (decided_by_user_id)
    REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE order_request_items (
  request_id BIGINT UNSIGNED NOT NULL,
  order_item_id BIGINT UNSIGNED NOT NULL,
  quantity INT UNSIGNED NOT NULL,
  PRIMARY KEY (request_id, order_item_id),
  KEY ix_order_request_items_item (order_item_id),
  CONSTRAINT fk_order_request_items_request FOREIGN KEY (request_id)
    REFERENCES order_requests (id) ON DELETE CASCADE,
  CONSTRAINT fk_order_request_items_item FOREIGN KEY (order_item_id)
    REFERENCES order_items (id) ON DELETE RESTRICT,
  CONSTRAINT ck_order_request_items_quantity CHECK (quantity > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE order_notifications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  order_id BIGINT UNSIGNED NOT NULL,
  event_key VARCHAR(60) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  state ENUM('queued', 'sending', 'sent', 'skipped', 'failed') NOT NULL DEFAULT 'queued',
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  due_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  outcome VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  finished_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_order_notifications_event (order_id, event_key),
  KEY ix_order_notifications_due (state, due_at),
  KEY ix_order_notifications_order (business_id, order_id),
  CONSTRAINT fk_order_notifications_order FOREIGN KEY (business_id, order_id)
    REFERENCES orders (business_id, id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
