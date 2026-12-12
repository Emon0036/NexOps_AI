# Database

NexOps AI uses one MySQL 8 database with one shared schema. Tables that belong to a business carry `business_id`, and every query against them must filter on it. There is no ORM: SQL goes through `mysql2` with `?` placeholders (`pool.execute`).

## Workspace schema

```mermaid
erDiagram
  users ||--o{ sessions : "has (CASCADE)"
  users ||--o{ business_members : "joins (RESTRICT)"
  businesses ||--o{ business_members : "has (RESTRICT)"
  businesses ||--o{ business_invitations : "receives (RESTRICT)"
  users ||--o{ business_invitations : "invites (RESTRICT)"
  users |o--o{ business_invitations : "responds (RESTRICT)"
  businesses |o--o{ audit_logs : "scopes (RESTRICT)"
  users |o--o{ audit_logs : "acted (SET NULL)"
  businesses ||--o{ channels : "connects (RESTRICT)"
  channels ||--o{ channel_contacts : "identifies (RESTRICT)"
  channels ||--o{ conversations : "receives (RESTRICT)"
  channel_contacts ||--o{ conversations : "participates (RESTRICT)"
  conversations ||--o{ messages : "contains (RESTRICT)"
  channels ||--o{ meta_webhook_events : "queues (RESTRICT)"

  users {
    bigint id PK
    varchar name
    varchar email UK "normalized lower-case, binary collation"
    varchar password_hash
    enum status "active | disabled"
  }
  sessions {
    bigint id PK
    bigint user_id FK
    binary32 refresh_token_hash UK "SHA-256 only"
    binary32 previous_token_hash UK "replay detection"
    datetime expires_at
    datetime rotated_at
    datetime revoked_at
    enum revoked_reason
  }
  businesses {
    bigint id PK
    varchar name
    varchar category
    char3 currency "ISO 4217, default BDT"
    varchar description
    varchar contact_email
    varchar phone
    varchar logo_ref
    enum status "active | archived"
  }
  business_members {
    bigint business_id PK, FK
    bigint user_id PK, FK
    enum role "owner | manager | agent | viewer"
    enum status "active | revoked"
  }
  business_invitations {
    bigint id PK
    bigint business_id FK
    bigint invited_by_user_id FK
    bigint responded_by_user_id FK
    varchar email
    enum role
    enum status
    datetime expires_at
  }
  audit_logs {
    bigint id PK
    bigint business_id FK "NULL = account-level event"
    bigint actor_user_id FK
    varchar action "e.g. member.role_changed"
    varchar resource_type
    varchar resource_id
    varchar request_id
    json safe_metadata "object; never secrets or message bodies"
  }
  channels {
    bigint id PK
    bigint business_id FK
    varchar external_account_id "Facebook Page ID"
    varbinary token_ciphertext "AES-256-GCM"
    enum status "connected | invalid | disconnected"
  }
  channel_contacts {
    bigint id PK
    bigint business_id FK
    bigint channel_id FK
    varchar external_user_id UK "Page-scoped ID"
    varchar display_name
    datetime profile_checked_at "last Meta name lookup"
  }
  conversations {
    bigint id PK
    bigint business_id FK
    bigint channel_id FK
    bigint contact_id FK
    varchar external_conversation_id UK
    enum status "open | pending | resolved"
  }
  messages {
    bigint id PK
    bigint business_id FK
    bigint conversation_id FK
    varchar external_message_id UK
    char client_request_id UK
    enum direction "inbound | outbound"
    enum delivery_status "received | pending | accepted | failed | unknown"
  }
  meta_webhook_events {
    bigint id PK
    bigint business_id FK
    bigint channel_id FK
    binary32 event_key UK "Page + provider message ID hash"
    enum status "pending | processing | processed | ignored | failed"
    datetime available_at
    datetime lease_expires_at
    datetime processed_at
  }
```

Every table also has `created_at`, and every table except `audit_logs` has `updated_at`. Both are `DATETIME(3)` in UTC.

| Table                  | Purpose and rules                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                | Accounts. The app trims and lower-cases emails before storing them, and a `CHECK` rejects any email that isn't. The binary collation makes `UNIQUE(email)` an exact match.                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `sessions`             | Refresh-token sessions (used from Phase 03). Only SHA-256 hashes are stored. On rotation the old hash moves to `previous_token_hash`, so a reused old token is recognised as a replay and the session is revoked. `revoked_at` and `revoked_reason` are set together or not at all. Sessions are deleted with their user.                                                                                                                                                                                                                                                                                                                             |
| `businesses`           | Tenants. They are archived, not deleted, so history stays.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `business_members`     | The single source of truth for who can do what in a business. The primary key `(business_id, user_id)` is the required `UNIQUE(business_id, user_id)`. Access is removed by revoking the membership, not deleting the row. Phase 04 creates a business and its owner in one transaction and enforces last-owner rules.                                                                                                                                                                                                                                                                                                                                |
| `business_invitations` | Migration 0006 adds `business_invitations`. Each row references a business and inviting user and stores the normalized recipient email, grantable role, expiry and status. Accepted and declined rows record the responding user and time. The generated `pending_email` column and unique key on `(business_id, pending_email)` allow one pending invitation per recipient per business while preserving closed history. Acceptance updates the invitation and activates the membership in one transaction.                                                                                                                                          |
| `audit_logs`           | Append-only trail. `business_id` is NULL for account-level events. If the actor's account is deleted, the log row stays and `actor_user_id` becomes NULL.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `channels`             | Migration 0008 stores Facebook Page identifiers and encrypted credentials. AES-256-GCM key material stays outside MySQL; a generated active Page ID and unique index prevent a Page from being connected to two workspaces. Disconnect clears the credential but preserves history.                                                                                                                                                                                                                                                                                                                                                                   |
| `channel_contacts`     | Page-scoped Messenger user IDs and display names. Composite foreign keys keep contacts inside their business and channel. `profile_checked_at` (migration 0011) records the last Meta name lookup so it runs at most once per 7 days.                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `conversations`        | Tenant-scoped provider conversation IDs, contact and status. Composite foreign keys prevent cross-business/channel links.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `messages`             | Text-only provider/local message history, direction, timestamp, read and delivery status. Provider IDs and client request IDs are unique per conversation for idempotent sync and sends.                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `ai_settings`          | Migration 0012. One row per business: `enabled`, `tone`, `reply_language`, and who accepted the AI data-sharing notice and when. A CHECK refuses `enabled` without that acceptance.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `ai_knowledge`         | Migration 0012. Owner-curated plain-text FAQ/policy entries (`title` ≤160, `body` ≤2000, `active`), scoped by `business_id`, at most 100 per business (service check).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `ai_usage`             | Migration 0012. One row per AI provider attempt: business, user, kind (`suggestion`/`test`), outcome, token counts, latency. No prompt, message or reply text. Feeds the per-business daily limit.                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `ai_autopilot_runs`    | Migration 0013. One row per customer message the auto-pilot considered: business, conversation, trigger message, outcome (`running`/`sent`/`handed_over`/`failed`), ASCII reason, reply message. Unique `(business_id, trigger_message_id)` gives at most one automatic reply per customer message. Composite FK to `conversations (business_id, id)`. No text. Migration 0013 also adds `ai_settings.autopilot_enabled` (CHECK: only with `enabled`), `messages.author_kind` (`person`/`ai_autopilot`, NULL for history) and the `autopilot` kind in `ai_usage`. Migration 0014 adds the `assistant` kind (owner inventory assistant) to `ai_usage`. |
| `meta_oauth_flows`     | Migration 0010. One row per owner Facebook login: SHA-256 of the state (unique), business, user, session, status and expiry. The Pages Meta returned (with Page tokens) are kept AES-256-GCM encrypted only while status is `authorized` (a CHECK enforces it) and are scrubbed on completion, decline, failure or expiry. Expired rows are deleted after a day. Migration 0010 also adds `channels.webhook_subscribed_at`.                                                                                                                                                                                                                           |
| `meta_webhook_events`  | Migration 0009 stores only supported, signed webhook text events mapped to a connected Page. A unique event hash deduplicates provider retries; tenant-composite foreign keys bind work to the channel's business. A leased, bounded worker retries after restart and clears message/contact values on terminal processing. Unknown/disconnected Pages are not inserted.                                                                                                                                                                                                                                                                              |

Phases 05 and 06 add module tables only when their features are built. Tenant child tables use composite foreign keys `(business_id, parent_id)` where practical.

## Conventions

- InnoDB, `utf8mb4`, default collation `utf8mb4_0900_ai_ci`. Codes and tokens use `ascii_bin`. Emails use `utf8mb4_bin`.
- Every pooled connection runs `SET time_zone = '+00:00'` and a strict `sql_mode` (`STRICT_ALL_TABLES`, `NO_ZERO_DATE`, `NO_ENGINE_SUBSTITUTION`, …). Invalid values fail instead of being silently changed.
- `BIGINT` and `DECIMAL` values come back as strings, so IDs and money never pass through floating point. Money columns (Phase 05) will be `DECIMAL`, and quantities will be integers.
- Lists are never stored as comma-separated text. There is no table per business and no dynamic schema.
- Multi-row invariants use `withTransaction(pool, work)` in `backend/src/db/pool.js`.

## Migrations

Migrations are SQL files in `database/migrations/`, named `NNNN_description.sql`, with one statement per line-ending `;`. The runner is `backend/src/db/migrator.js`. It works like this:

- It records each migration in `schema_migrations` with a SHA-256 checksum. Line endings are normalised first, so Windows and Linux checkouts give the same checksum.
- It holds a MySQL named lock while running, so two concurrent runs cannot interleave.
- It refuses to run when an applied migration has been edited, an applied migration's file is missing, a new migration is numbered before the latest applied one, or a file is misnamed.
- MySQL commits DDL implicitly, so a failed migration is **not** rolled back. The error names the migration and the failing statement. Earlier statements of that migration may already be applied, and the migration is not recorded. Fix the schema by hand, then re-run. Each foundation migration creates a single table to keep this small.
- It is forward-only. There is no down, reset or drop command. To change the schema, add a new migration.

```sh
npm run db:migrate -- --status                  # pending list, changes nothing
npm run db:migrate                              # apply to DB_* (local host)
npm run db:migrate -- --allow-remote            # required when DB_HOST is not local
npm run db:migrate -- --target=test             # apply to the isolated TEST_DB_* database
```

The command prints only the target kind (local/remote) and the TLS mode. It never prints host names, user names or passwords.

## Configuration (`backend/.env`, git-ignored)

Edit the file directly. Never paste values into chat, issues or shell commands.

| Variable                    | Notes                                                                                                                            |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `DB_HOST`, `DB_PORT`        | Host name or IP and port (default 3306).                                                                                         |
| `DB_NAME`, `DB_USER`        | Database and account.                                                                                                            |
| `DB_PASSWORD`               | Only the password. A value containing whitespace is rejected at startup, because it is almost always a pasted connection string. |
| `DB_SSL_MODE`               | `verify` (default): TLS with certificate and host-name checks. `disabled`: only for a local host outside production.             |
| `DB_CA_PATH`                | Optional PEM file, if the provider requires its own CA.                                                                          |
| `DB_CONNECTION_LIMIT`       | Pool size (default 5). Keep it within the provider's per-user connection limit.                                                  |
| `TEST_DB_*` (same suffixes) | Isolated test database. Must be on a local server, and its name must end in `_test`.                                             |

The backend validates these at startup and refuses to start if any is invalid. The error names the variable, never its value.

## Isolated test database (required for `npm run test:db`)

The integration tests drop and recreate every table in the test database. The guard in `backend/src/db/testDatabaseGuard.js` therefore refuses any target that is:

- not on a loopback host,
- named without a `_test` suffix,
- the same database as `DB_*`, or
- used while `NODE_ENV=production`.

`resetTestDatabase` also re-checks the connected schema name before dropping anything.

**One-time setup on your local MySQL server (Windows service `MySQL80`) with MySQL Workbench:**

1. Open Workbench and connect to your local server as root (the _Local instance_ connection on port 3306).
2. Open a new SQL tab and run the following. Replace the placeholder with a new password you choose; type it only here and in `backend/.env`.

   ```sql
   CREATE DATABASE nexops_test CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
   CREATE USER 'nexops_test'@'127.0.0.1' IDENTIFIED BY '<choose a password>';
   GRANT ALL PRIVILEGES ON nexops_test.* TO 'nexops_test'@'127.0.0.1';
   ```

3. In `backend/.env` add `TEST_DB_HOST=127.0.0.1`, `TEST_DB_PORT=3306`, `TEST_DB_NAME=nexops_test`, `TEST_DB_USER=nexops_test`, `TEST_DB_PASSWORD=<that password>` and `TEST_DB_SSL_MODE=disabled`.
4. Run `npm run test:db`.

The privileges cover only `nexops_test`, so the test account cannot read or change any other database. CI starts its own throwaway MySQL 8.4 service instead (`.github/workflows/ci.yml`).

## App database for development (local)

`DB_*` points at the local MySQL 8.0 server (Windows service `MySQL80`), database `nexops_dev`, account `nexops_app`@`127.0.0.1` with privileges on `nexops_dev` only. It was created in Workbench with:

```sql
CREATE DATABASE nexops_dev CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER 'nexops_app'@'127.0.0.1' IDENTIFIED BY '<choose a password>';
GRANT ALL PRIVILEGES ON nexops_dev.* TO 'nexops_app'@'127.0.0.1';
```

Then `backend/.env` gets `DB_HOST=127.0.0.1`, `DB_NAME=nexops_dev`, `DB_USER=nexops_app`, `DB_PASSWORD=…` and `DB_SSL_MODE=disabled`, and `npm run db:migrate` creates the tables.

- On another computer, install MySQL Server 8, repeat the SQL above, create that machine's `backend/.env` and run `npm run db:migrate`. The schema is rebuilt from the migrations. Data does not move unless you export and import it (`mysqldump`).
- With `DB_SSL_MODE=disabled`, the pool allows MySQL 8's `caching_sha2_password` login to fetch the server's RSA key (`allowPublicKeyRetrieval`). That is only safe on a connection nobody can intercept, which is why `disabled` is accepted only for a loopback host outside production.

### Cloud providers checked (2026-12-12)

- **filess.io (free):** the connection worked with verified TLS, but the server is **MySQL 5.7**. That version is end-of-life, ignores `CHECK` constraints, and lacks `REGEXP_LIKE` and `utf8mb4_0900_ai_ci`. It has a 5-connection-per-user limit. Not used; nothing was written there.
- **Aiven:** free MySQL was retired (no new services after 2026-11-06; existing ones are deleted on 2026-12-21). The cheapest MySQL plan is paid. Not used.
- A cloud MySQL 8 database is chosen in Phase 10. Oracle's Always Free MySQL HeatWave is the free candidate; check its limits then.

## Readiness

- `GET /api/v1/health` is liveness and never touches the database.
- `GET /api/v1/health/ready` returns `200 {"status":"ready"}` when `SELECT 1` succeeds within 2 s, otherwise `503 {"status":"unavailable"}`. The reason (driver error code only) goes to the server log, never to the response.

## Seed data

There is no seed data yet. Tests create their own rows in the test database. Any future seed script must refuse to run outside development and test.
