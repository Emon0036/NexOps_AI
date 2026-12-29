-- Commerce 2.2 E06: external variants and shared stock in store mappings.
--   external_mappings.variant_id          the remote variant ('' for a product without variants), so
--                                         each remote variant points at exactly one local SKU
--   external_mappings.source_business_id  the business whose stock the SKU is: this one, or another
--                                         one that granted it to this store. Existing rows get their
--                                         own business; nothing else about them changes.
--   external_mappings.listing_id          the grant behind a shared SKU, checked again at import
--
-- Recovery: MySQL DDL auto-commits per statement. If the first ALTER applied and a later statement
-- failed, run the remaining statements by hand (the UPDATE is safe to repeat), then record 0031.
-- Rollback after success: see docs/commerce/RUNBOOK.md (0031).

ALTER TABLE external_mappings
  ADD COLUMN variant_id VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  ADD COLUMN source_business_id BIGINT UNSIGNED NULL,
  ADD COLUMN listing_id BIGINT UNSIGNED NULL,
  DROP PRIMARY KEY,
  ADD PRIMARY KEY (connection_id, remote_id, variant_id);

UPDATE external_mappings SET source_business_id = business_id WHERE source_business_id IS NULL;

ALTER TABLE external_mappings
  MODIFY COLUMN source_business_id BIGINT UNSIGNED NOT NULL,
  DROP FOREIGN KEY fk_external_mapping_product,
  ADD CONSTRAINT fk_external_mapping_source FOREIGN KEY (source_business_id, product_id)
    REFERENCES products (business_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_external_mapping_listing FOREIGN KEY (business_id, listing_id)
    REFERENCES store_listings (store_business_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT ck_external_mappings_source
    CHECK ((listing_id IS NULL) = (source_business_id = business_id));
