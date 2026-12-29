-- Commerce E08: indexes for the busiest list queries, measured with 20,000 products and 60,000
-- orders in one business (see docs/commerce/RELEASE_CHECKLIST.md). Additive only; no data changes.
--   orders.ix_orders_business_created       Orders page without filters: newest first, so a
--                                           page no longer sorts every order of the business
--   products.ix_products_storefront_newest  Public catalog "Newest" sort on visible, active items
--   products.ix_products_business_created   Admin products list, newest first
-- InnoDB appends the primary key to every secondary index, so the "id DESC" tie-breakers are
-- covered too.
--
-- Recovery: each ALTER is one statement. If the file fails part-way, drop whichever of these
-- indexes exist (ALTER TABLE ... DROP INDEX) and re-run it.

ALTER TABLE orders
  ADD KEY ix_orders_business_created (business_id, created_at);

ALTER TABLE products
  ADD KEY ix_products_storefront_newest (business_id, storefront_visible, status, storefront_published_at),
  ADD KEY ix_products_business_created (business_id, created_at);
