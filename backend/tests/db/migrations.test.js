import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MigrationError, loadMigrations, runMigrations } from '../../src/db/migrator.js';
import { createTestPool, resetTestDatabase } from './testDatabase.js';

const FOUNDATION_TABLES = [
  'ai_autopilot_runs',
  'ai_knowledge',
  'ai_quota_days',
  'ai_settings',
  'ai_usage',
  'audit_logs',
  'business_invitations',
  'business_members',
  'businesses',
  'channel_contacts',
  'channels',
  'collection_listings',
  'collections',
  'contact_messages',
  'conversations',
  'customer_accounts',
  'customer_addresses',
  'customer_sessions',
  'customer_tokens',
  'customer_carts',
  'customer_wishlists',
  'customers',
  'expenses',
  'external_connections',
  'external_events',
  'external_mappings',
  'external_orders',
  'inventory_movements',
  'listing_page_promotions',
  'media_assets',
  'media_blobs',
  'messages',
  'meta_oauth_flows',
  'meta_webhook_events',
  'newsletter_subscribers',
  'order_events',
  'order_items',
  'order_notifications',
  'order_request_items',
  'order_requests',
  'orders',
  'product_families',
  'product_images',
  'product_questions',
  'product_reviews',
  'products',
  'promotion_redemptions',
  'promotion_targets',
  'promotions',
  'sessions',
  'store_content',
  'store_listings',
  'store_page_links',
  'storefront_delivery_options',
  'storefront_revision_media',
  'storefront_revisions',
  'storefronts',
  'users',
  'web_chat_messages',
  'web_chat_sessions',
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
    expect(rerun).toEqual({ applied: [], pending: [], alreadyApplied: 35 });
    const status = await runMigrations(pool, { dryRun: true });
    expect(status.pending).toEqual([]);
  });

  it('serialize concurrent runs with the migration lock', async () => {
    await resetTestDatabase(pool);
    const [first, second] = await Promise.all([runMigrations(pool), runMigrations(pool)]);
    expect(first.applied.length + second.applied.length).toBe(35);
    const [[{ count }]] = await pool.query('SELECT COUNT(*) AS count FROM schema_migrations');
    expect(Number(count)).toBe(35);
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
      { name: 'fk_ai_knowledge_channel', onDelete: 'RESTRICT' },
      { name: 'fk_ai_knowledge_created_by', onDelete: 'SET NULL' },
      { name: 'fk_ai_quota_days_business', onDelete: 'RESTRICT' },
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
      { name: 'fk_collection_listings_collection', onDelete: 'CASCADE' },
      { name: 'fk_collection_listings_listing', onDelete: 'CASCADE' },
      { name: 'fk_collections_business', onDelete: 'RESTRICT' },
      { name: 'fk_contact_messages_business', onDelete: 'RESTRICT' },
      { name: 'fk_conversations_channel', onDelete: 'RESTRICT' },
      { name: 'fk_conversations_contact', onDelete: 'RESTRICT' },
      { name: 'fk_customer_accounts_store', onDelete: 'RESTRICT' },
      { name: 'fk_customer_addresses_account', onDelete: 'RESTRICT' },
      { name: 'fk_customer_carts_account', onDelete: 'CASCADE' },
      { name: 'fk_customer_sessions_account', onDelete: 'CASCADE' },
      { name: 'fk_customer_tokens_account', onDelete: 'CASCADE' },
      { name: 'fk_customer_wishlists_account', onDelete: 'CASCADE' },
      { name: 'fk_customers_business', onDelete: 'RESTRICT' },
      { name: 'fk_delivery_options_storefront', onDelete: 'CASCADE' },
      { name: 'fk_expenses_business', onDelete: 'RESTRICT' },
      { name: 'fk_external_business', onDelete: 'NO ACTION' },
      { name: 'fk_external_event_connection', onDelete: 'NO ACTION' },
      { name: 'fk_external_mapping_connection', onDelete: 'NO ACTION' },
      { name: 'fk_external_mapping_listing', onDelete: 'RESTRICT' },
      { name: 'fk_external_mapping_source', onDelete: 'RESTRICT' },
      { name: 'fk_external_order_connection', onDelete: 'NO ACTION' },
      { name: 'fk_external_order_local', onDelete: 'NO ACTION' },
      { name: 'fk_inventory_actor', onDelete: 'RESTRICT' },
      { name: 'fk_inventory_business', onDelete: 'RESTRICT' },
      { name: 'fk_inventory_order_item', onDelete: 'RESTRICT' },
      { name: 'fk_inventory_product', onDelete: 'RESTRICT' },
      { name: 'fk_listing_page_promotions_link', onDelete: 'CASCADE' },
      { name: 'fk_listing_page_promotions_listing', onDelete: 'CASCADE' },
      { name: 'fk_media_assets_business', onDelete: 'RESTRICT' },
      { name: 'fk_media_assets_created_by', onDelete: 'SET NULL' },
      { name: 'fk_messages_conversation', onDelete: 'RESTRICT' },
      { name: 'fk_messages_unknown_reviewed_by', onDelete: 'SET NULL' },
      { name: 'fk_meta_oauth_flows_business', onDelete: 'RESTRICT' },
      { name: 'fk_meta_oauth_flows_session', onDelete: 'CASCADE' },
      { name: 'fk_meta_oauth_flows_user', onDelete: 'CASCADE' },
      { name: 'fk_meta_webhook_events_channel', onDelete: 'RESTRICT' },
      { name: 'fk_newsletter_subscribers_business', onDelete: 'RESTRICT' },
      { name: 'fk_order_events_actor', onDelete: 'SET NULL' },
      { name: 'fk_order_events_order', onDelete: 'RESTRICT' },
      { name: 'fk_order_items_business', onDelete: 'RESTRICT' },
      { name: 'fk_order_items_order', onDelete: 'CASCADE' },
      { name: 'fk_order_items_product', onDelete: 'RESTRICT' },
      { name: 'fk_order_items_source_product', onDelete: 'RESTRICT' },
      { name: 'fk_order_notifications_order', onDelete: 'RESTRICT' },
      { name: 'fk_order_request_items_item', onDelete: 'RESTRICT' },
      { name: 'fk_order_request_items_request', onDelete: 'CASCADE' },
      { name: 'fk_order_requests_account', onDelete: 'RESTRICT' },
      { name: 'fk_order_requests_decider', onDelete: 'SET NULL' },
      { name: 'fk_order_requests_order', onDelete: 'RESTRICT' },
      { name: 'fk_orders_business', onDelete: 'RESTRICT' },
      { name: 'fk_orders_customer', onDelete: 'RESTRICT' },
      { name: 'fk_orders_customer_account', onDelete: 'RESTRICT' },
      { name: 'fk_orders_referral_link', onDelete: 'RESTRICT' },
      { name: 'fk_orders_tenant_customer', onDelete: 'NO ACTION' },
      { name: 'fk_product_families_business', onDelete: 'RESTRICT' },
      { name: 'fk_product_images_media', onDelete: 'RESTRICT' },
      { name: 'fk_product_images_product', onDelete: 'RESTRICT' },
      { name: 'fk_product_questions_business', onDelete: 'RESTRICT' },
      { name: 'fk_product_reviews_item', onDelete: 'CASCADE' },
      { name: 'fk_product_reviews_order', onDelete: 'CASCADE' },
      { name: 'fk_products_business', onDelete: 'RESTRICT' },
      { name: 'fk_products_family', onDelete: 'RESTRICT' },
      { name: 'fk_promotion_redemptions_order', onDelete: 'RESTRICT' },
      { name: 'fk_promotion_redemptions_promotion', onDelete: 'RESTRICT' },
      { name: 'fk_promotion_targets_promotion', onDelete: 'CASCADE' },
      { name: 'fk_promotions_business', onDelete: 'RESTRICT' },
      { name: 'fk_revision_media_media', onDelete: 'RESTRICT' },
      { name: 'fk_revision_media_revision', onDelete: 'CASCADE' },
      { name: 'fk_sessions_user', onDelete: 'CASCADE' },
      { name: 'fk_store_content_business', onDelete: 'RESTRICT' },
      { name: 'fk_store_listings_granted_by', onDelete: 'RESTRICT' },
      { name: 'fk_store_listings_product', onDelete: 'RESTRICT' },
      { name: 'fk_store_listings_revoked_by', onDelete: 'RESTRICT' },
      { name: 'fk_store_listings_store', onDelete: 'RESTRICT' },
      { name: 'fk_store_page_links_channel', onDelete: 'RESTRICT' },
      { name: 'fk_store_page_links_collection', onDelete: 'RESTRICT' },
      { name: 'fk_store_page_links_linked_by', onDelete: 'RESTRICT' },
      { name: 'fk_store_page_links_revoked_by', onDelete: 'RESTRICT' },
      { name: 'fk_store_page_links_store', onDelete: 'RESTRICT' },
      { name: 'fk_storefront_revisions_created_by', onDelete: 'SET NULL' },
      { name: 'fk_storefront_revisions_store', onDelete: 'RESTRICT' },
      { name: 'fk_storefronts_business', onDelete: 'RESTRICT' },
      { name: 'fk_storefronts_draft_revision', onDelete: 'RESTRICT' },
      { name: 'fk_storefronts_hero', onDelete: 'RESTRICT' },
      { name: 'fk_storefronts_logo', onDelete: 'RESTRICT' },
      { name: 'fk_storefronts_published_revision', onDelete: 'RESTRICT' },
      { name: 'fk_storefronts_theme_published_by', onDelete: 'SET NULL' },
      { name: 'fk_storefronts_updated_by', onDelete: 'SET NULL' },
      { name: 'fk_web_chat_messages_session', onDelete: 'CASCADE' },
      { name: 'fk_web_chat_messages_staff', onDelete: 'SET NULL' },
      { name: 'fk_web_chat_sessions_account', onDelete: 'CASCADE' },
      { name: 'fk_web_chat_sessions_assigned', onDelete: 'SET NULL' },
      { name: 'fk_web_chat_sessions_business', onDelete: 'RESTRICT' },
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
      'ai_quota_days.PRIMARY',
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
      'collection_listings.PRIMARY',
      'collections.PRIMARY',
      'collections.uq_collections_business_id',
      'collections.uq_collections_business_slug',
      'contact_messages.PRIMARY',
      'conversations.PRIMARY',
      'conversations.uq_conversations_business_id',
      'conversations.uq_conversations_external',
      'customer_accounts.PRIMARY',
      'customer_accounts.uq_customer_accounts_business_id',
      'customer_accounts.uq_customer_accounts_email',
      'customer_addresses.PRIMARY',
      'customer_addresses.uq_customer_addresses_default',
      'customer_carts.PRIMARY',
      'customer_sessions.PRIMARY',
      'customer_sessions.uq_customer_sessions_token',
      'customer_tokens.PRIMARY',
      'customer_tokens.uq_customer_tokens_hash',
      'customer_wishlists.PRIMARY',
      'customers.PRIMARY',
      'customers.uq_customers_business_id',
      'expenses.PRIMARY',
      'external_connections.PRIMARY',
      'external_connections.uq_external_business',
      'external_connections.uq_external_origin',
      'external_connections.uq_external_provider',
      'external_connections.uq_external_public',
      'external_events.PRIMARY',
      'external_events.uq_external_event',
      'external_mappings.PRIMARY',
      'external_mappings.uq_external_product',
      'external_mappings.uq_external_sku',
      'external_orders.PRIMARY',
      'external_orders.uq_external_order',
      'inventory_movements.PRIMARY',
      'listing_page_promotions.PRIMARY',
      'media_assets.PRIMARY',
      'media_assets.uq_media_assets_business_id',
      'media_assets.uq_media_assets_storage_key',
      'media_blobs.PRIMARY',
      'messages.PRIMARY',
      'messages.uq_messages_client_request',
      'messages.uq_messages_external',
      'meta_oauth_flows.PRIMARY',
      'meta_oauth_flows.uq_meta_oauth_flows_business_id',
      'meta_oauth_flows.uq_meta_oauth_flows_state',
      'meta_webhook_events.PRIMARY',
      'meta_webhook_events.uq_meta_webhook_events_key',
      'newsletter_subscribers.PRIMARY',
      'newsletter_subscribers.uq_newsletter_subscribers_confirm',
      'newsletter_subscribers.uq_newsletter_subscribers_email',
      'newsletter_subscribers.uq_newsletter_subscribers_unsubscribe',
      'order_events.PRIMARY',
      'order_items.PRIMARY',
      'order_notifications.PRIMARY',
      'order_notifications.uq_order_notifications_event',
      'order_request_items.PRIMARY',
      'order_requests.PRIMARY',
      'order_requests.uq_order_requests_active',
      'orders.PRIMARY',
      'orders.uq_orders_business_id',
      'orders.uq_orders_business_number',
      'orders.uq_orders_business_request',
      'orders.uq_orders_tracking_token',
      'product_families.PRIMARY',
      'product_families.uq_product_families_business_id',
      'product_images.PRIMARY',
      'product_images.uq_product_images_media',
      'product_images.uq_product_images_position',
      'product_questions.PRIMARY',
      'product_reviews.PRIMARY',
      'product_reviews.uq_product_reviews_business_id',
      'product_reviews.uq_product_reviews_order_item',
      'products.PRIMARY',
      'products.uq_products_business_id',
      'products.uq_products_business_sku',
      'products.uq_products_business_slug',
      'products.uq_products_family_variant',
      'promotion_redemptions.PRIMARY',
      'promotion_redemptions.uq_promotion_redemptions_order',
      'promotion_targets.PRIMARY',
      'promotions.PRIMARY',
      'promotions.uq_promotions_business_id',
      'promotions.uq_promotions_code',
      'sessions.PRIMARY',
      'sessions.uq_sessions_previous_token_hash',
      'sessions.uq_sessions_refresh_token_hash',
      'store_content.PRIMARY',
      'store_content.uq_store_content_slug',
      'store_listings.PRIMARY',
      'store_listings.uq_store_listings_business_id',
      'store_listings.uq_store_listings_sku',
      'store_listings.uq_store_listings_slug',
      'store_page_links.PRIMARY',
      'store_page_links.uq_store_page_links_active_channel',
      'store_page_links.uq_store_page_links_business_id',
      'store_page_links.uq_store_page_links_ref',
      'store_page_links.uq_store_page_links_store_channel',
      'storefront_delivery_options.PRIMARY',
      'storefront_delivery_options.uq_delivery_options_business_id',
      'storefront_delivery_options.uq_delivery_options_position',
      'storefront_revision_media.PRIMARY',
      'storefront_revisions.PRIMARY',
      'storefront_revisions.uq_storefront_revisions_business_id',
      'storefront_revisions.uq_storefront_revisions_number',
      'storefronts.PRIMARY',
      'storefronts.uq_storefronts_slug',
      'users.PRIMARY',
      'users.uq_users_email',
      'web_chat_messages.PRIMARY',
      'web_chat_messages.uq_web_chat_messages_client',
      'web_chat_messages.uq_web_chat_messages_reply',
      'web_chat_sessions.PRIMARY',
      'web_chat_sessions.uq_web_chat_sessions_business_id',
      'web_chat_sessions.uq_web_chat_sessions_token',
    ]);
  });
});
