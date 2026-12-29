-- Commerce 2.2 E01: one selling store for several Facebook Pages, collections, scoped listing
-- grants and product variants. Additive only: no existing row changes, no business is linked.
--   product_families              a parent that groups existing SKUs of one business (variants)
--   products.brand                optional brand shown with the product
--   products.family_id            the SKU's parent family, NULL for a simple product
--   products.variant_options      the SKU's option values, e.g. {"Size":"M","Color":"Black"}
--   products.variant_key          normalized option combination, unique within a family
--   collections                   store-owned groupings (Clothing, Perfume, Gifts ...)
--   store_page_links              a Facebook Page (a channel, possibly of another business of
--                                 the same owner) authorized to promote the selling store; one
--                                 active store per Page; rights expire and must be re-verified
--   store_listings                an item sold through the store, keyed by store + source SKU.
--                                 For the store's own SKUs it only carries collections and Page
--                                 promotions (visibility stays products.storefront_visible). For
--                                 another business's SKU it is the revocable listing grant: stock,
--                                 price and cost stay with the source product, nothing is copied.
--   collection_listings           collection membership
--   listing_page_promotions       which linked Pages promote a listing (none = website only)
-- Every child row repeats the store business id and references (business_id, id), so a row can
-- never point at another tenant's collection, listing or Page link.
--
-- Recovery: MySQL DDL auto-commits per statement. If this file fails part-way, drop whichever of
-- the new tables exist (listing_page_promotions, collection_listings, store_listings,
-- store_page_links, collections), drop fk_products_family, uq_products_family_variant and the
-- four new products columns if present, drop product_families, then re-run the file.
-- Rollback after success (no data in the new tables is lost elsewhere; source products, stock,
-- channels and orders are untouched): the same drops in the same order, then delete the
-- schema_migrations row for 0023 so the file can be applied again later.

CREATE TABLE product_families (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(160) NOT NULL,
  option_names JSON NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_product_families_business_id (business_id, id),
  KEY ix_product_families_business_name (business_id, name),
  CONSTRAINT fk_product_families_business FOREIGN KEY (business_id) REFERENCES businesses (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

ALTER TABLE products
  ADD COLUMN brand VARCHAR(80) NULL,
  ADD COLUMN family_id BIGINT UNSIGNED NULL,
  ADD COLUMN variant_options JSON NULL,
  ADD COLUMN variant_key VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  ADD UNIQUE KEY uq_products_family_variant (business_id, family_id, variant_key),
  ADD CONSTRAINT fk_products_family FOREIGN KEY (business_id, family_id)
    REFERENCES product_families (business_id, id) ON DELETE RESTRICT;

CREATE TABLE collections (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  slug VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name VARCHAR(120) NOT NULL,
  description VARCHAR(500) NULL,
  visible BOOLEAN NOT NULL DEFAULT TRUE,
  position INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_collections_business_id (business_id, id),
  UNIQUE KEY uq_collections_business_slug (business_id, slug),
  KEY ix_collections_business_visible (business_id, visible, position),
  CONSTRAINT fk_collections_business FOREIGN KEY (business_id) REFERENCES businesses (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE store_page_links (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  store_business_id BIGINT UNSIGNED NOT NULL,
  channel_business_id BIGINT UNSIGNED NOT NULL,
  channel_id BIGINT UNSIGNED NOT NULL,
  ref_slug VARCHAR(48) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  status ENUM('active', 'revoked') NOT NULL DEFAULT 'active',
  active_channel_id BIGINT UNSIGNED
    GENERATED ALWAYS AS (CASE WHEN status = 'active' THEN channel_id ELSE NULL END) STORED,
  default_collection_id BIGINT UNSIGNED NULL,
  linked_by_user_id BIGINT UNSIGNED NOT NULL,
  rights_verified_at DATETIME(3) NOT NULL,
  rights_expires_at DATETIME(3) NOT NULL,
  revoked_at DATETIME(3) NULL,
  revoked_by_user_id BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_store_page_links_business_id (store_business_id, id),
  UNIQUE KEY uq_store_page_links_store_channel (store_business_id, channel_id),
  UNIQUE KEY uq_store_page_links_ref (store_business_id, ref_slug),
  UNIQUE KEY uq_store_page_links_active_channel (active_channel_id),
  KEY ix_store_page_links_store_status (store_business_id, status),
  KEY ix_store_page_links_channel (channel_business_id, channel_id),
  CONSTRAINT fk_store_page_links_store FOREIGN KEY (store_business_id) REFERENCES businesses (id) ON DELETE RESTRICT,
  CONSTRAINT fk_store_page_links_channel FOREIGN KEY (channel_business_id, channel_id)
    REFERENCES channels (business_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_store_page_links_collection FOREIGN KEY (store_business_id, default_collection_id)
    REFERENCES collections (business_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_store_page_links_linked_by FOREIGN KEY (linked_by_user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_store_page_links_revoked_by FOREIGN KEY (revoked_by_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE store_listings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  store_business_id BIGINT UNSIGNED NOT NULL,
  source_business_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  status ENUM('active', 'revoked') NOT NULL DEFAULT 'active',
  published BOOLEAN NOT NULL DEFAULT FALSE,
  slug VARCHAR(160) CHARACTER SET ascii COLLATE ascii_bin NULL,
  granted_by_user_id BIGINT UNSIGNED NULL,
  published_at DATETIME(3) NULL,
  revoked_at DATETIME(3) NULL,
  revoked_by_user_id BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_store_listings_business_id (store_business_id, id),
  UNIQUE KEY uq_store_listings_sku (store_business_id, source_business_id, product_id),
  UNIQUE KEY uq_store_listings_slug (store_business_id, slug),
  KEY ix_store_listings_visible (store_business_id, status, published, published_at),
  KEY ix_store_listings_source (source_business_id, product_id),
  CONSTRAINT fk_store_listings_store FOREIGN KEY (store_business_id) REFERENCES businesses (id) ON DELETE RESTRICT,
  CONSTRAINT fk_store_listings_product FOREIGN KEY (source_business_id, product_id)
    REFERENCES products (business_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_store_listings_granted_by FOREIGN KEY (granted_by_user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_store_listings_revoked_by FOREIGN KEY (revoked_by_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE collection_listings (
  business_id BIGINT UNSIGNED NOT NULL,
  collection_id BIGINT UNSIGNED NOT NULL,
  listing_id BIGINT UNSIGNED NOT NULL,
  position INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (collection_id, listing_id),
  KEY ix_collection_listings_listing (business_id, listing_id),
  KEY ix_collection_listings_collection (business_id, collection_id, position),
  CONSTRAINT fk_collection_listings_collection FOREIGN KEY (business_id, collection_id)
    REFERENCES collections (business_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_collection_listings_listing FOREIGN KEY (business_id, listing_id)
    REFERENCES store_listings (store_business_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE listing_page_promotions (
  business_id BIGINT UNSIGNED NOT NULL,
  listing_id BIGINT UNSIGNED NOT NULL,
  link_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (listing_id, link_id),
  KEY ix_listing_page_promotions_link (business_id, link_id),
  CONSTRAINT fk_listing_page_promotions_listing FOREIGN KEY (business_id, listing_id)
    REFERENCES store_listings (store_business_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_listing_page_promotions_link FOREIGN KEY (business_id, link_id)
    REFERENCES store_page_links (store_business_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
