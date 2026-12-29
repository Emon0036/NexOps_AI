-- Commerce E03: guest checkout. Additive only; existing orders keep their behaviour.
--   orders.source               where the order came from (existing rows: 'manual')
--   orders.request_hash         SHA-256 of the normalized order request, so a reused request_key
--                               with a different payload is rejected instead of replayed
--   orders.shipping_* / delivery_label / customer_note
--                               snapshot of what the buyer entered at checkout
--   orders.tracking_token_hash  SHA-256 of the guest's opaque tracking token (never the token)
--   orders.tracking_expires_at  the token stops working after this time
--   order_items.product_sku / unit_cost   historical snapshot at the time of sale
--
-- Recovery: MySQL DDL auto-commits per statement. If this file fails part-way, drop whichever
-- of the columns and keys below exist (ALTER TABLE ... DROP COLUMN / DROP INDEX) and re-run it.

ALTER TABLE orders
  ADD COLUMN source ENUM('manual', 'storefront', 'external') NOT NULL DEFAULT 'manual' AFTER payment_method,
  ADD COLUMN request_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER request_key,
  ADD COLUMN shipping_name VARCHAR(160) NULL,
  ADD COLUMN shipping_phone VARCHAR(32) NULL,
  ADD COLUMN shipping_email VARCHAR(254) NULL,
  ADD COLUMN shipping_address VARCHAR(300) NULL,
  ADD COLUMN shipping_city VARCHAR(80) NULL,
  ADD COLUMN shipping_area VARCHAR(120) NULL,
  ADD COLUMN delivery_label VARCHAR(60) NULL,
  ADD COLUMN customer_note VARCHAR(500) NULL,
  ADD COLUMN tracking_token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN tracking_expires_at DATETIME(3) NULL,
  ADD UNIQUE KEY uq_orders_tracking_token (tracking_token_hash),
  ADD KEY ix_orders_business_source (business_id, source, created_at),
  ADD CONSTRAINT ck_orders_tracking CHECK (
    (tracking_token_hash IS NULL AND tracking_expires_at IS NULL)
    OR (tracking_token_hash IS NOT NULL AND tracking_expires_at IS NOT NULL)
  );

ALTER TABLE order_items
  ADD COLUMN product_sku VARCHAR(80) NULL AFTER product_name,
  ADD COLUMN unit_cost DECIMAL(12,2) UNSIGNED NULL AFTER unit_price;
