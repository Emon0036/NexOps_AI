-- PostgreSQL port of the MySQL migration of the same name (NexOps MySQL -> Postgres/Neon).
-- Table/column/constraint names are unchanged. See reports/schema/NOTES.md for every
-- conversion decision. Recovery notes below are the original MySQL ones: Postgres DDL is
-- transactional, so with the ported migrator a failed file rolls back whole and can simply
-- be re-run after fixing the cause.

-- Membership is the single source of truth for who may act in a business and with which role.
-- The primary key doubles as UNIQUE(business_id, user_id). Rows are revoked, not deleted.
CREATE TABLE business_members (
  business_id bigint NOT NULL,
  user_id bigint NOT NULL,
  role varchar(7) CONSTRAINT ck_business_members_role CHECK (role IN ('owner', 'manager', 'agent', 'viewer')) NOT NULL,
  status varchar(7) CONSTRAINT ck_business_members_status CHECK (status IN ('active', 'revoked')) NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (business_id, user_id),
  CONSTRAINT fk_business_members_business FOREIGN KEY (business_id) REFERENCES businesses (id) ON DELETE RESTRICT,
  CONSTRAINT fk_business_members_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT
);
CREATE INDEX ix_business_members_user ON business_members (user_id, status);
CREATE TRIGGER trg_business_members_set_updated_at BEFORE UPDATE ON business_members FOR EACH ROW EXECUTE FUNCTION set_updated_at();
