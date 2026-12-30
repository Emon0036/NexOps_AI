-- PostgreSQL port of the MySQL migration of the same name (NexOps MySQL -> Postgres/Neon).
-- Table/column/constraint names are unchanged. See reports/schema/NOTES.md for every
-- conversion decision. Recovery notes below are the original MySQL ones: Postgres DDL is
-- transactional, so with the ported migrator a failed file rolls back whole and can simply
-- be re-run after fixing the cause.

-- Uploaded images kept in the database (MEDIA_STORAGE_DRIVER=database), for hosts without a
-- permanent disk such as Render. The 'local' driver never touches this table. Additive only.
-- There is no foreign key to media_assets: a file is stored just before its row is inserted.
-- Recovery: a single statement, so a failure leaves nothing behind; fix the cause and re-run.
CREATE TABLE media_blobs (
  storage_key VARCHAR(64) NOT NULL,
  data bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (storage_key),
  CONSTRAINT ck_media_blobs_key CHECK (storage_key ~ '^[A-Za-z0-9_-]{32}[.](jpg|png|webp)$')
);
