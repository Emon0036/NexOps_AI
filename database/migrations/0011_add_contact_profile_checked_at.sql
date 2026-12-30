-- PostgreSQL port of the MySQL migration of the same name (NexOps MySQL -> Postgres/Neon).
-- Table/column/constraint names are unchanged. See reports/schema/NOTES.md for every
-- conversion decision. Recovery notes below are the original MySQL ones: Postgres DDL is
-- transactional, so with the ported migrator a failed file rolls back whole and can simply
-- be re-run after fixing the cause.

-- Records when the Meta User Profile API was last asked for a contact's name, so the worker
-- makes at most one profile request per contact per interval instead of one per message.
ALTER TABLE channel_contacts
  ADD COLUMN profile_checked_at timestamptz NULL;
