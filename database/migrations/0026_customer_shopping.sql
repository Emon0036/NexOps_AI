-- PostgreSQL port of the MySQL migration of the same name (NexOps MySQL -> Postgres/Neon).
-- Table/column/constraint names are unchanged. See reports/schema/NOTES.md for every
-- conversion decision. Recovery notes below are the original MySQL ones: Postgres DDL is
-- transactional, so with the ported migrator a failed file rolls back whole and can simply
-- be re-run after fixing the cause.

-- Commerce 2.2 E02: per-store customer cart and wishlist persistence.
--
-- These tables belong to a storefront customer account, never a CRM customer or staff user.
-- Product SKU identity is stored as the public product slug and is re-validated against the
-- live published catalog on every read. No price, stock or cost is persisted here.
--
-- Rollback: DROP TABLE customer_wishlists, customer_carts; both statements are reversible only
-- after confirming no application code is still writing them. MySQL DDL auto-commits.

CREATE TABLE customer_carts (
  business_id bigint NOT NULL,
  account_id bigint NOT NULL,
  product_slug VARCHAR(160) NOT NULL,
  quantity smallint CHECK (quantity BETWEEN 0 AND 255) NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (business_id, account_id, product_slug),
  CONSTRAINT fk_customer_carts_account FOREIGN KEY (business_id, account_id)
    REFERENCES customer_accounts (business_id, id) ON DELETE CASCADE,
  CONSTRAINT ck_customer_carts_quantity CHECK (quantity BETWEEN 1 AND 10),
  CONSTRAINT ck_customer_carts_slug CHECK (product_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);
CREATE INDEX ix_customer_carts_account ON customer_carts (business_id, account_id);
CREATE TRIGGER trg_customer_carts_set_updated_at BEFORE UPDATE ON customer_carts FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE customer_wishlists (
  business_id bigint NOT NULL,
  account_id bigint NOT NULL,
  product_slug VARCHAR(160) NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (business_id, account_id, product_slug),
  CONSTRAINT fk_customer_wishlists_account FOREIGN KEY (business_id, account_id)
    REFERENCES customer_accounts (business_id, id) ON DELETE CASCADE,
  CONSTRAINT ck_customer_wishlists_slug CHECK (product_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);
CREATE INDEX ix_customer_wishlists_account ON customer_wishlists (business_id, account_id);
CREATE TRIGGER trg_customer_wishlists_set_updated_at BEFORE UPDATE ON customer_wishlists FOR EACH ROW EXECUTE FUNCTION set_updated_at();
