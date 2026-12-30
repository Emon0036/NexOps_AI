-- PostgreSQL port of the MySQL migration of the same name (NexOps MySQL -> Postgres/Neon).
-- Table/column/constraint names are unchanged. See reports/schema/NOTES.md for every
-- conversion decision. Recovery notes below are the original MySQL ones: Postgres DDL is
-- transactional, so with the ported migrator a failed file rolls back whole and can simply
-- be re-run after fixing the cause.

-- Messenger auto-scan: connected Pages check Meta about once a minute by default so new
-- messages (and AI auto-pilot replies) do not wait for a manual Sync or a webhook delivery.
-- Owners/managers can switch a Page to manual scan in the inbox; manual Sync stays available.
-- last_scan_attempt_at is the claim timestamp the auto-scan worker uses to avoid double scans.
ALTER TABLE channels
  ADD COLUMN scan_mode varchar(6) CONSTRAINT ck_channels_scan_mode CHECK (scan_mode IN ('auto', 'manual')) NOT NULL DEFAULT 'auto',
  ADD COLUMN last_scan_attempt_at timestamptz NULL;
CREATE INDEX ix_channels_auto_scan ON channels (status, scan_mode, last_scan_attempt_at);
