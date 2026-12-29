-- Commerce 2.2 E01B: visual store editor. Every saved theme is an immutable revision; the
-- storefront row holds two pointers, the editors' current draft and the public (published)
-- revision, so publishing and restoring are single pointer moves inside one transaction.
-- Restoring an older version or resetting to the NOVARA preset creates a new revision; nothing
-- is overwritten. storefront_revision_media lists the uploaded images a revision uses, so the
-- public media route can serve exactly the images of the published revision and an image in use
-- cannot be deleted. Additive only: existing stores keep rendering as before until an owner
-- publishes a theme (published_revision_id stays NULL).
--
-- Recovery: MySQL DDL auto-commits, so a failure leaves the statements before it applied and
-- this file unrecorded. Check which objects exist (SHOW TABLES, SHOW CREATE TABLE storefronts),
-- then either run the remaining statements by hand in order and re-run the migrator, or drop
-- only what this file created, in this order: the storefronts foreign keys
-- fk_storefronts_draft_revision and fk_storefronts_published_revision, the storefronts columns
-- draft_revision_id, published_revision_id, theme_published_at and theme_published_by_user_id
-- (with fk_storefronts_theme_published_by), then storefront_revision_media and
-- storefront_revisions; then re-run the migrator.

CREATE TABLE storefront_revisions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  number INT UNSIGNED NOT NULL,
  schema_version SMALLINT UNSIGNED NOT NULL,
  kind ENUM('save', 'restore', 'reset') NOT NULL,
  source_revision_id BIGINT UNSIGNED NULL,
  document JSON NOT NULL,
  byte_size INT UNSIGNED NOT NULL,
  created_by_user_id BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_storefront_revisions_number (business_id, number),
  UNIQUE KEY uq_storefront_revisions_business_id (business_id, id),
  CONSTRAINT fk_storefront_revisions_store FOREIGN KEY (business_id) REFERENCES storefronts (business_id) ON DELETE RESTRICT,
  CONSTRAINT fk_storefront_revisions_created_by FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT ck_storefront_revisions_size CHECK (byte_size > 0 AND byte_size <= 65536),
  CONSTRAINT ck_storefront_revisions_version CHECK (schema_version >= 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE storefront_revision_media (
  business_id BIGINT UNSIGNED NOT NULL,
  revision_id BIGINT UNSIGNED NOT NULL,
  media_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (revision_id, media_id),
  KEY ix_revision_media_media (business_id, media_id),
  CONSTRAINT fk_revision_media_revision FOREIGN KEY (business_id, revision_id) REFERENCES storefront_revisions (business_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_revision_media_media FOREIGN KEY (business_id, media_id) REFERENCES media_assets (business_id, id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

ALTER TABLE storefronts
  ADD COLUMN draft_revision_id BIGINT UNSIGNED NULL AFTER cod_note,
  ADD COLUMN published_revision_id BIGINT UNSIGNED NULL AFTER draft_revision_id,
  ADD COLUMN theme_published_at DATETIME(3) NULL AFTER published_revision_id,
  ADD COLUMN theme_published_by_user_id BIGINT UNSIGNED NULL AFTER theme_published_at,
  ADD CONSTRAINT fk_storefronts_draft_revision FOREIGN KEY (business_id, draft_revision_id) REFERENCES storefront_revisions (business_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_storefronts_published_revision FOREIGN KEY (business_id, published_revision_id) REFERENCES storefront_revisions (business_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_storefronts_theme_published_by FOREIGN KEY (theme_published_by_user_id) REFERENCES users (id) ON DELETE SET NULL;
