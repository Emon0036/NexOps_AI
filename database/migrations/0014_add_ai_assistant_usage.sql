-- PostgreSQL port of the MySQL migration of the same name (NexOps MySQL -> Postgres/Neon).
-- Table/column/constraint names are unchanged. See reports/schema/NOTES.md for every
-- conversion decision. Recovery notes below are the original MySQL ones: Postgres DDL is
-- transactional, so with the ported migrator a failed file rolls back whole and can simply
-- be re-run after fixing the cause.

-- Phase 08 addendum: owner inventory assistant (decided by the user 2026-12-13). Its provider
-- calls are counted with the other AI usage; still no prompt, question or answer text is stored.
ALTER TABLE ai_usage
  DROP CONSTRAINT ck_ai_usage_kind;
ALTER TABLE ai_usage ADD CONSTRAINT ck_ai_usage_kind CHECK (kind IN ('suggestion', 'test', 'autopilot', 'assistant'));
