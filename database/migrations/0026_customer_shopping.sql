-- Commerce 2.2 E02: per-store customer cart and wishlist persistence.
--
-- These tables belong to a storefront customer account, never a CRM customer or staff user.
-- Product SKU identity is stored as the public product slug and is re-validated against the
-- live published catalog on every read. No price, stock or cost is persisted here.
--
-- Rollback: DROP TABLE customer_wishlists, customer_carts; both statements are reversible only
-- after confirming no application code is still writing them. MySQL DDL auto-commits.

CREATE TABLE customer_carts (
  business_id BIGINT UNSIGNED NOT NULL,
  account_id BIGINT UNSIGNED NOT NULL,
  product_slug VARCHAR(160) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  quantity TINYINT UNSIGNED NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (business_id, account_id, product_slug),
  KEY ix_customer_carts_account (business_id, account_id),
  CONSTRAINT fk_customer_carts_account FOREIGN KEY (business_id, account_id)
    REFERENCES customer_accounts (business_id, id) ON DELETE CASCADE,
  CONSTRAINT ck_customer_carts_quantity CHECK (quantity BETWEEN 1 AND 10),
  CONSTRAINT ck_customer_carts_slug CHECK (product_slug REGEXP '^[a-z0-9]+(-[a-z0-9]+)*$')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE customer_wishlists (
  business_id BIGINT UNSIGNED NOT NULL,
  account_id BIGINT UNSIGNED NOT NULL,
  product_slug VARCHAR(160) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (business_id, account_id, product_slug),
  KEY ix_customer_wishlists_account (business_id, account_id),
  CONSTRAINT fk_customer_wishlists_account FOREIGN KEY (business_id, account_id)
    REFERENCES customer_accounts (business_id, id) ON DELETE CASCADE,
  CONSTRAINT ck_customer_wishlists_slug CHECK (product_slug REGEXP '^[a-z0-9]+(-[a-z0-9]+)*$')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
