-- PostgreSQL port of the MySQL migration of the same name (NexOps MySQL -> Postgres/Neon).
-- Table/column/constraint names are unchanged. See reports/schema/NOTES.md for every
-- conversion decision. Recovery notes below are the original MySQL ones: Postgres DDL is
-- transactional, so with the ported migrator a failed file rolls back whole and can simply
-- be re-run after fixing the cause.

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
  ADD COLUMN source varchar(10) CONSTRAINT ck_orders_source CHECK (source IN ('manual', 'storefront', 'external')) NOT NULL DEFAULT 'manual',
  ADD COLUMN request_hash CHAR(64) NULL,
  ADD COLUMN shipping_name VARCHAR(160) NULL,
  ADD COLUMN shipping_phone VARCHAR(32) NULL,
  ADD COLUMN shipping_email VARCHAR(254) NULL,
  ADD COLUMN shipping_address VARCHAR(300) NULL,
  ADD COLUMN shipping_city VARCHAR(80) NULL,
  ADD COLUMN shipping_area VARCHAR(120) NULL,
  ADD COLUMN delivery_label VARCHAR(60) NULL,
  ADD COLUMN customer_note VARCHAR(500) NULL,
  ADD COLUMN tracking_token_hash CHAR(64) NULL,
  ADD COLUMN tracking_expires_at timestamptz NULL,
  ADD CONSTRAINT uq_orders_tracking_token UNIQUE (tracking_token_hash),
  ADD CONSTRAINT ck_orders_tracking CHECK (
    (tracking_token_hash IS NULL AND tracking_expires_at IS NULL)
    OR (tracking_token_hash IS NOT NULL AND tracking_expires_at IS NOT NULL)
  );
CREATE INDEX ix_orders_business_source ON orders (business_id, source, created_at);

ALTER TABLE order_items
  ADD COLUMN product_sku VARCHAR(80) NULL,
  ADD COLUMN unit_cost numeric(12,2) CHECK (unit_cost >= 0) NULL;
