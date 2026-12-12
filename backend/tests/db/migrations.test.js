import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MigrationError, loadMigrations, runMigrations } from '../../src/db/migrator.js';
import { createTestPool, resetTestDatabase } from './testDatabase.js';

const FOUNDATION_TABLES = [
  'ai_autopilot_runs',
  'ai_knowledge',
  'ai_settings',
  'ai_usage',
  'audit_logs',
  'business_invitations',
  'business_members',
  'businesses',
  'channel_contacts',
  'channels',
  'conversations',
  'customers',
  'expenses',
  'inventory_movements',
  'messages',
  'meta_oauth_flows',
  'meta_webhook_events',
  'order_items',
  'orders',
  'products',
  'sessions',
  'users',
];
let pool;

beforeAll(() => {
  pool = createTestPool();
});
afterAll(async () => {
  if (!pool) return;
  await resetTestDatabase(pool);
  await pool.end();
});

async function tableNames() {
  const [rows] = await pool.query(
    'SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE() ORDER BY table_name',
  );
  return rows.map((row) => row.name);
}

describe('migration failure handling', () => {
  it('stops at a failing statement, records nothing for it, and names it', async () => {
    await resetTestDatabase(pool);
    const dir = mkdtempSync(join(tmpdir(), 'nexops-failing-'));
    try {
      writeFileSync(
        join(dir, '0001_ok.sql'),
        'CREATE TABLE t_ok (id INT PRIMARY KEY) ENGINE=InnoDB;',
      );
      writeFileSync(
        join(dir, '0002_broken.sql'),
        'CREATE TABLE t_partial (id INT PRIMARY KEY) ENGINE=InnoDB;\nCREATE TABLE t_bad (id NOT_A_TYPE);',
      );

      const error = await runMigrations(pool, { dir }).catch((e) => e);
      expect(error).toBeInstanceOf(MigrationError);
      expect(error.message).toMatch(/0002_broken failed at statement 2 of 2 \(ER_PARSE_ERROR/);

      const [history] = await pool.query('SELECT name FROM schema_migrations');
      expect(history.map((row) => row.name)).toEqual(['0001_ok']);
      // DDL commits implicitly: the first statement of the failed migration stays applied.
      expect(await tableNames()).toEqual(['schema_migrations', 't_ok', 't_partial']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('repository migrations on a fresh database', () => {
  it('apply in order and record checksums', async () => {
    await resetTestDatabase(pool);
    const result = await runMigrations(pool);

    const files = loadMigrations();
    expect(result.applied).toEqual(files.map((m) => m.name));
    expect(await tableNames()).toEqual([...FOUNDATION_TABLES, 'schema_migrations'].sort());

    const [history] = await pool.query(
      'SELECT version, name, checksum FROM schema_migrations ORDER BY version',
    );
    expect(history).toEqual(
      files.map(({ version, name, checksum }) => ({ version, name, checksum })),
    );
  });

  it('are safe to re-run: nothing is applied twice', async () => {
    const rerun = await runMigrations(pool);
    expect(rerun).toEqual({ applied: [], pending: [], alreadyApplied: 14 });
    const status = await runMigrations(pool, { dryRun: true });
    expect(status.pending).toEqual([]);
  });

  it('serialize concurrent runs with the migration lock', async () => {
    await resetTestDatabase(pool);
    const [first, second] = await Promise.all([runMigrations(pool), runMigrations(pool)]);
    expect(first.applied.length + second.applied.length).toBe(14);
    const [[{ count }]] = await pool.query('SELECT COUNT(*) AS count FROM schema_migrations');
    expect(Number(count)).toBe(14);
  });

  it('create InnoDB utf8mb4 tables only', async () => {
    const [rows] = await pool.query(
      `SELECT table_name AS name, engine AS engine, table_collation AS collation
         FROM information_schema.tables WHERE table_schema = DATABASE()`,
    );
    for (const row of rows) {
      expect(row.engine, row.name).toBe('InnoDB');
      expect(row.collation, row.name).toMatch(/^utf8mb4_/);
    }
  });

  it('declare the expected foreign keys and unique keys', async () => {
    const [fks] = await pool.query(
      `SELECT constraint_name AS name, delete_rule AS onDelete
         FROM information_schema.referential_constraints
        WHERE constraint_schema = DATABASE() ORDER BY constraint_name`,
    );
    expect(fks).toEqual([
      { name: 'fk_ai_autopilot_runs_conversation', onDelete: 'RESTRICT' },
      { name: 'fk_ai_knowledge_business', onDelete: 'RESTRICT' },
      { name: 'fk_ai_knowledge_created_by', onDelete: 'SET NULL' },
      { name: 'fk_ai_settings_business', onDelete: 'RESTRICT' },
      { name: 'fk_ai_settings_disclosure_user', onDelete: 'SET NULL' },
      { name: 'fk_ai_settings_updated_by', onDelete: 'SET NULL' },
      { name: 'fk_ai_usage_business', onDelete: 'RESTRICT' },
      { name: 'fk_ai_usage_user', onDelete: 'SET NULL' },
      { name: 'fk_audit_logs_actor', onDelete: 'SET NULL' },
      { name: 'fk_audit_logs_business', onDelete: 'RESTRICT' },
      { name: 'fk_business_invitations_business', onDelete: 'RESTRICT' },
      { name: 'fk_business_invitations_inviter', onDelete: 'RESTRICT' },
      { name: 'fk_business_invitations_responder', onDelete: 'RESTRICT' },
      { name: 'fk_business_members_business', onDelete: 'RESTRICT' },
      { name: 'fk_business_members_user', onDelete: 'RESTRICT' },
      { name: 'fk_channel_contacts_channel', onDelete: 'RESTRICT' },
      { name: 'fk_channels_business', onDelete: 'RESTRICT' },
      { name: 'fk_conversations_channel', onDelete: 'RESTRICT' },
      { name: 'fk_conversations_contact', onDelete: 'RESTRICT' },
      { name: 'fk_customers_business', onDelete: 'RESTRICT' },
      { name: 'fk_expenses_business', onDelete: 'RESTRICT' },
      { name: 'fk_inventory_actor', onDelete: 'RESTRICT' },
      { name: 'fk_inventory_business', onDelete: 'RESTRICT' },
      { name: 'fk_inventory_product', onDelete: 'RESTRICT' },
      { name: 'fk_messages_conversation', onDelete: 'RESTRICT' },
      { name: 'fk_meta_oauth_flows_business', onDelete: 'RESTRICT' },
      { name: 'fk_meta_oauth_flows_session', onDelete: 'CASCADE' },
      { name: 'fk_meta_oauth_flows_user', onDelete: 'CASCADE' },
      { name: 'fk_meta_webhook_events_channel', onDelete: 'RESTRICT' },
      { name: 'fk_order_items_business', onDelete: 'RESTRICT' },
      { name: 'fk_order_items_order', onDelete: 'CASCADE' },
      { name: 'fk_order_items_product', onDelete: 'RESTRICT' },
      { name: 'fk_orders_business', onDelete: 'RESTRICT' },
      { name: 'fk_orders_customer', onDelete: 'RESTRICT' },
      { name: 'fk_orders_tenant_customer', onDelete: 'NO ACTION' },
      { name: 'fk_products_business', onDelete: 'RESTRICT' },
      { name: 'fk_sessions_user', onDelete: 'CASCADE' },
    ]);

    const [uniques] = await pool.query(
      `SELECT table_name AS tbl, index_name AS name
         FROM information_schema.statistics
        WHERE table_schema = DATABASE() AND non_unique = 0 AND seq_in_index = 1
          AND table_name <> 'schema_migrations'
        ORDER BY table_name, index_name`,
    );
    expect(uniques.map((u) => `${u.tbl}.${u.name}`)).toEqual([
      'ai_autopilot_runs.PRIMARY',
      'ai_autopilot_runs.uq_ai_autopilot_runs_trigger',
      'ai_knowledge.PRIMARY',
      'ai_knowledge.uq_ai_knowledge_business_id',
      'ai_settings.PRIMARY',
      'ai_usage.PRIMARY',
      'audit_logs.PRIMARY',
      'business_invitations.PRIMARY',
      'business_invitations.uq_business_invitations_pending',
      'business_members.PRIMARY',
      'businesses.PRIMARY',
      'channel_contacts.PRIMARY',
      'channel_contacts.uq_channel_contacts_external',
      'channel_contacts.uq_channel_contacts_id',
      'channels.PRIMARY',
      'channels.uq_channels_active_page',
      'channels.uq_channels_business_id',
      'conversations.PRIMARY',
      'conversations.uq_conversations_business_id',
      'conversations.uq_conversations_external',
      'customers.PRIMARY',
      'customers.uq_customers_business_id',
      'expenses.PRIMARY',
      'inventory_movements.PRIMARY',
      'messages.PRIMARY',
      'messages.uq_messages_client_request',
      'messages.uq_messages_external',
      'meta_oauth_flows.PRIMARY',
      'meta_oauth_flows.uq_meta_oauth_flows_business_id',
      'meta_oauth_flows.uq_meta_oauth_flows_state',
      'meta_webhook_events.PRIMARY',
      'meta_webhook_events.uq_meta_webhook_events_key',
      'order_items.PRIMARY',
      'orders.PRIMARY',
      'orders.uq_orders_business_number',
      'orders.uq_orders_business_request',
      'products.PRIMARY',
      'products.uq_products_business_sku',
      'sessions.PRIMARY',
      'sessions.uq_sessions_previous_token_hash',
      'sessions.uq_sessions_refresh_token_hash',
      'users.PRIMARY',
      'users.uq_users_email',
    ]);
  });
});
