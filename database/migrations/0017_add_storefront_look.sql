-- PostgreSQL port of the MySQL migration of the same name (NexOps MySQL -> Postgres/Neon).
-- Table/column/constraint names are unchanged. See reports/schema/NOTES.md for every
-- conversion decision. Recovery notes below are the original MySQL ones: Postgres DDL is
-- transactional, so with the ported migrator a failed file rolls back whole and can simply
-- be re-run after fixing the cause.

-- Commerce E02: a tenant-chosen storefront look (heading typeface, paper tone and grid density).
-- Additive with a default, so existing stores keep rendering with the modern look.
-- Recovery: a single statement; if it fails nothing changed.

ALTER TABLE storefronts
  ADD COLUMN look varchar(9) CONSTRAINT ck_storefronts_look CHECK (look IN ('modern', 'editorial')) NOT NULL DEFAULT 'modern';
