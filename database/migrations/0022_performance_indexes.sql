-- PostgreSQL port of the MySQL migration of the same name (NexOps MySQL -> Postgres/Neon).
-- Table/column/constraint names are unchanged. See reports/schema/NOTES.md for every
-- conversion decision. Recovery notes below are the original MySQL ones: Postgres DDL is
-- transactional, so with the ported migrator a failed file rolls back whole and can simply
-- be re-run after fixing the cause.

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

CREATE INDEX ix_orders_business_created ON orders (business_id, created_at);

CREATE INDEX ix_products_storefront_newest ON products (business_id, storefront_visible, status, storefront_published_at);
CREATE INDEX ix_products_business_created ON products (business_id, created_at);
