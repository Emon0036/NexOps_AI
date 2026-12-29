-- Commerce E07: order operations. Additive only; existing orders keep their data and behaviour.
--   orders.courier_name / tracking_code   manual delivery details typed by staff (no courier API)
--   orders.paid_at / refunded_at          when staff recorded the payment or the refund
--                                          (NULL for orders recorded before E07)
--   orders.uq_orders_business_id          lets child tables reference (business_id, id)
--   order_events                           per-order timeline: status, payment and delivery
--                                          changes with the acting user and an optional note
--   storefronts.cod_enabled / cod_note     store payment settings; online payment stays off
--
-- Recovery: MySQL DDL auto-commits per statement. If this file fails part-way, drop
-- order_events if it exists, drop whichever of the new columns and keys exist
-- (ALTER TABLE ... DROP COLUMN / DROP INDEX) and re-run it.

ALTER TABLE orders
  ADD COLUMN courier_name VARCHAR(60) NULL,
  ADD COLUMN tracking_code VARCHAR(80) NULL,
  ADD COLUMN paid_at DATETIME(3) NULL,
  ADD COLUMN refunded_at DATETIME(3) NULL,
  ADD UNIQUE KEY uq_orders_business_id (business_id, id),
  ADD KEY ix_orders_business_payment (business_id, payment_status, created_at);

CREATE TABLE order_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  order_id BIGINT UNSIGNED NOT NULL,
  kind ENUM('status', 'payment', 'delivery') NOT NULL,
  from_value VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NULL,
  to_value VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NULL,
  restocked BOOLEAN NULL,
  note VARCHAR(300) NULL,
  actor_user_id BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_order_events_order (business_id, order_id, id),
  CONSTRAINT fk_order_events_order FOREIGN KEY (business_id, order_id) REFERENCES orders (business_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_order_events_actor FOREIGN KEY (actor_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

ALTER TABLE storefronts
  ADD COLUMN cod_enabled BOOLEAN NOT NULL DEFAULT TRUE AFTER free_delivery_min,
  ADD COLUMN cod_note VARCHAR(200) NULL AFTER cod_enabled;
