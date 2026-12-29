-- Uploaded images kept in the database (MEDIA_STORAGE_DRIVER=database), for hosts without a
-- permanent disk such as Render. The 'local' driver never touches this table. Additive only.
-- There is no foreign key to media_assets: a file is stored just before its row is inserted.
-- Recovery: a single statement, so a failure leaves nothing behind; fix the cause and re-run.
CREATE TABLE media_blobs (
  storage_key VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  data MEDIUMBLOB NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (storage_key),
  CONSTRAINT ck_media_blobs_key CHECK (REGEXP_LIKE(storage_key, '^[A-Za-z0-9_-]{32}[.](jpg|png|webp)$', 'c'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
