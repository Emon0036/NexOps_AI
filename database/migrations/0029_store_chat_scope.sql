-- PostgreSQL port of the MySQL migration of the same name (NexOps MySQL -> Postgres/Neon).
-- Table/column/constraint names are unchanged. See reports/schema/NOTES.md for every
-- conversion decision. Recovery notes below are the original MySQL ones: Postgres DDL is
-- transactional, so with the ported migrator a failed file rolls back whole and can simply
-- be re-run after fixing the cause.

-- Commerce 2.2 E04: website chat bound to a shopper's account, and Page-scoped AI. Additive only;
-- no existing row is rewritten and every default keeps today's behavior.
--   web_chat_sessions.customer_account_id  the signed-in shopper a chat belongs to. NULL is a guest
--                                          chat opened by its random token. Set only for a chat
--                                          started while signed in, or when the shopper agrees to
--                                          save a guest chat; from then on only a live session of
--                                          that account opens it.
--   web_chat_sessions.account_linked_at    when that happened; the newest one is the current chat
--   store_page_links.ai_whole_store        owner setting: the Page's Messenger AI may recommend
--                                          the store's whole published catalog, not only the items
--                                          promoted on that Page
--   ai_knowledge.channel_id                NULL: used for every Page of the business and the
--                                          website. Set: used only for that Page's conversations.
--
-- Recovery: MySQL DDL auto-commits per statement. If this file fails part-way, drop whichever of
-- the constraints, keys and columns below exist, then re-run it.
-- Rollback after success: see docs/commerce/RUNBOOK.md (0029).

ALTER TABLE web_chat_sessions
  ADD COLUMN customer_account_id bigint NULL,
  ADD COLUMN account_linked_at timestamptz NULL,
  ADD CONSTRAINT fk_web_chat_sessions_account FOREIGN KEY (business_id, customer_account_id)
    REFERENCES customer_accounts (business_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT ck_web_chat_sessions_account
    CHECK ((customer_account_id IS NULL) = (account_linked_at IS NULL));
CREATE INDEX ix_web_chat_sessions_account ON web_chat_sessions (business_id, customer_account_id, account_linked_at);

ALTER TABLE store_page_links
  ADD COLUMN ai_whole_store BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE ai_knowledge
  ADD COLUMN channel_id bigint NULL,
  ADD CONSTRAINT fk_ai_knowledge_channel FOREIGN KEY (business_id, channel_id)
    REFERENCES channels (business_id, id) ON DELETE RESTRICT;
CREATE INDEX ix_ai_knowledge_channel ON ai_knowledge (business_id, channel_id);
