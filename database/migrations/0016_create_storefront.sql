-- Commerce E01: storefront settings, uploaded images and storefront visibility for existing
-- products. Additive only. Existing products get storefront_visible = FALSE, so nothing becomes
-- public until an owner or manager publishes it. No catalog or stock data is copied.
--
-- Recovery: MySQL DDL auto-commits, so a failure leaves the statements before it applied and
-- this file unrecorded. Check which objects exist (SHOW TABLES, SHOW CREATE TABLE products),
-- run the remaining statements by hand in order, then re-run the migrator, or drop only the
-- objects this file created (product_images, storefront_delivery_options, storefronts, the new
-- products columns and keys, media_assets) and re-run it.

CREATE TABLE media_assets (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  storage_key VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  mime_type ENUM('image/jpeg', 'image/png', 'image/webp') NOT NULL,
  byte_size INT UNSIGNED NOT NULL,
  width SMALLINT UNSIGNED NOT NULL,
  height SMALLINT UNSIGNED NOT NULL,
  sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_by_user_id BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_media_assets_storage_key (storage_key),
  UNIQUE KEY uq_media_assets_business_id (business_id, id),
  KEY ix_media_assets_business_time (business_id, created_at),
  CONSTRAINT fk_media_assets_business FOREIGN KEY (business_id) REFERENCES businesses (id) ON DELETE RESTRICT,
  CONSTRAINT fk_media_assets_created_by FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT ck_media_assets_key CHECK (REGEXP_LIKE(storage_key, '^[A-Za-z0-9_-]{32}[.](jpg|png|webp)$', 'c')),
  CONSTRAINT ck_media_assets_size CHECK (byte_size > 0 AND width > 0 AND height > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

ALTER TABLE products
  ADD COLUMN slug VARCHAR(160) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER sku,
  ADD COLUMN storefront_visible BOOLEAN NOT NULL DEFAULT FALSE AFTER status,
  ADD COLUMN storefront_published_at DATETIME(3) NULL AFTER storefront_visible,
  ADD UNIQUE KEY uq_products_business_id (business_id, id),
  ADD UNIQUE KEY uq_products_business_slug (business_id, slug),
  ADD KEY ix_products_storefront (business_id, storefront_visible, status, category),
  ADD CONSTRAINT ck_products_slug CHECK (slug IS NULL OR REGEXP_LIKE(slug, '^[a-z0-9]+(-[a-z0-9]+)*$', 'c')),
  ADD CONSTRAINT ck_products_visible_needs_slug CHECK (storefront_visible = FALSE OR slug IS NOT NULL);

CREATE TABLE storefronts (
  business_id BIGINT UNSIGNED NOT NULL,
  slug VARCHAR(48) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  status ENUM('draft', 'published') NOT NULL DEFAULT 'draft',
  published_at DATETIME(3) NULL,
  display_name VARCHAR(120) NULL,
  tagline VARCHAR(160) NULL,
  hero_title VARCHAR(120) NULL,
  hero_body VARCHAR(300) NULL,
  accent_color CHAR(7) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '#2b4c7e',
  logo_media_id BIGINT UNSIGNED NULL,
  hero_media_id BIGINT UNSIGNED NULL,
  contact_email VARCHAR(254) NULL,
  contact_phone VARCHAR(32) NULL,
  contact_address VARCHAR(300) NULL,
  shipping_policy TEXT NULL,
  returns_policy TEXT NULL,
  privacy_policy TEXT NULL,
  free_delivery_min DECIMAL(12,2) UNSIGNED NULL,
  ai_chat_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by_user_id BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (business_id),
  UNIQUE KEY uq_storefronts_slug (slug),
  KEY ix_storefronts_status (status),
  CONSTRAINT fk_storefronts_business FOREIGN KEY (business_id) REFERENCES businesses (id) ON DELETE RESTRICT,
  CONSTRAINT fk_storefronts_logo FOREIGN KEY (business_id, logo_media_id) REFERENCES media_assets (business_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_storefronts_hero FOREIGN KEY (business_id, hero_media_id) REFERENCES media_assets (business_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_storefronts_updated_by FOREIGN KEY (updated_by_user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT ck_storefronts_slug CHECK (CHAR_LENGTH(slug) BETWEEN 3 AND 48 AND REGEXP_LIKE(slug, '^[a-z0-9]+(-[a-z0-9]+)*$', 'c')),
  CONSTRAINT ck_storefronts_accent CHECK (REGEXP_LIKE(accent_color, '^#[0-9a-f]{6}$', 'c')),
  CONSTRAINT ck_storefronts_published_at CHECK (status = 'draft' OR published_at IS NOT NULL)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE storefront_delivery_options (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  label VARCHAR(60) NOT NULL,
  fee DECIMAL(12,2) UNSIGNED NOT NULL,
  eta VARCHAR(60) NULL,
  position TINYINT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_delivery_options_business_id (business_id, id),
  UNIQUE KEY uq_delivery_options_position (business_id, position),
  CONSTRAINT fk_delivery_options_storefront FOREIGN KEY (business_id) REFERENCES storefronts (business_id) ON DELETE CASCADE,
  CONSTRAINT ck_delivery_options_label CHECK (CHAR_LENGTH(TRIM(label)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE product_images (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  media_id BIGINT UNSIGNED NOT NULL,
  position TINYINT UNSIGNED NOT NULL,
  alt_text VARCHAR(160) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_product_images_position (business_id, product_id, position),
  UNIQUE KEY uq_product_images_media (business_id, product_id, media_id),
  KEY ix_product_images_media (business_id, media_id),
  CONSTRAINT fk_product_images_product FOREIGN KEY (business_id, product_id) REFERENCES products (business_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_product_images_media FOREIGN KEY (business_id, media_id) REFERENCES media_assets (business_id, id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
