# NexOps Commerce: runbook

Local development and verification. Run every command from the repository root (`NexOps_AI/`).

## Environment

- Config lives only in `backend/.env` (git-ignored by `*.env`). Template: `backend/.env.example`. Never paste values into prompts, logs or commits.
- Variable names currently set locally (values not recorded): `NODE_ENV PORT APP_ORIGIN LOG_LEVEL TRUST_PROXY_HOPS DB_* TEST_DB_* AI_PROVIDER AI_MODEL GROQ_API_KEY JWT_ACCESS_SECRET CSRF_SECRET REGISTRATION_MODE META_OAUTH_REDIRECT_URI COMMERCE_ENCRYPTION_KEY`.
- Not set locally, so live Messenger is unavailable on this machine: `META_APP_ID META_APP_SECRET META_WEBHOOK_VERIFY_TOKEN META_LOGIN_CONFIG_ID TOKEN_ENCRYPTION_KEY` (or `CHANNEL_TOKEN_ENCRYPTION_KEY`). Storefront work (E01–E04) does not need them.
- Media (E01, optional, defaults fine): `MEDIA_STORAGE_DRIVER` (`local`), `MEDIA_LOCAL_DIR` (default `backend/storage/media`, git-ignored), `MEDIA_MAX_UPLOAD_BYTES` (5 MiB). Back up this folder with the database; images are not in MySQL.
- Databases: local MySQL 8.0 service `MySQL80`. App DB `DB_*` holds real dev data; **never reset it**. Test DB `TEST_DB_*` must be local, end in `_test` and differ from `DB_*` (`backend/src/db/testDatabaseGuard.js`). `test:db` and `test:e2e` drop and recreate the test DB.

## Commands

| Purpose                          | Command                                                                                                         |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Dev servers (4000 API, 5173 web) | `npm run dev`                                                                                                   |
| Lint + format check              | `npm run lint`                                                                                                  |
| Unit tests (backend + frontend)  | `npm test`                                                                                                      |
| DB integration tests (test DB)   | `npm run test:db`                                                                                               |
| E2E (test DB, ports 4100/5174)   | `PLAYWRIGHT_CHANNEL=msedge npm run test:e2e` (PowerShell: `$env:PLAYWRIGHT_CHANNEL='msedge'; npm run test:e2e`) |
| Build                            | `npm run build`                                                                                                 |
| Migration status (read-only)     | `npm run db:migrate -- --status` / `-- --status --target=test`                                                  |
| Apply migrations to app DB       | `npm run db:migrate` (only after the phase is approved and a backup exists)                                     |

Notes:

- Run `test:db` and `test:e2e` one after the other, never together (shared test DB).
- E2E refuses ports 4000/5173 and never reuses running servers.
- Playwright's own Chromium is blocked by Windows Application Control here; use installed Edge. Do not try to bypass the policy.
- Frontend tests occasionally fail in bulk with "Invalid Chai property"; rerun before treating it as a real failure.
- Apply a new migration before the dev backend reloads code that depends on it (`--watch-path=src`).

## Guest checkout settings (optional)

Set in the ignored `backend/.env` only; defaults apply when unset. Names: `ORDER_TRACKING_TTL_DAYS` (1–365, default 60: how long a guest tracking link works) and `CHECKOUT_ORDERS_PER_10_MIN` (default 20: store orders per visitor IP per 10 minutes). COD needs no gateway key. Tracking tokens are random and stored only as SHA-256 hashes, so there is no secret to configure or rotate; shortening the TTL does not shorten links already issued (their expiry is stored per order).

## Website chat settings (optional)

The owner turns chat on per store (Storefront › Customer chat). The assistant also needs `AI_PROVIDER`, `AI_MODEL`, `GROQ_API_KEY` and the owner's acceptance of the AI data-sharing notice on the AI page; without them chats go to the team (Unified Inbox › Website chat). Optional names, defaults apply when unset: `AI_STOREFRONT_DAILY_LIMIT` (100 assistant answers per business per UTC day, also counted in `AI_DAILY_BUSINESS_LIMIT`), `WEB_CHAT_MESSAGES_PER_SESSION` (40), `WEB_CHAT_RETENTION_DAYS` (30; an hourly job in the API process deletes older chats). Chat tokens are random and hashed, so there is nothing to rotate. The E2E backend sets `AI_PROVIDER` empty so the browser suite can never reach a real provider, even when `backend/.env` has a key.

Live check (not automated, uses provider quota): with an opted-in test business, publish a store with chat on, accept the AI notice, ask "৳২,০০০ এর মধ্যে হালকা সুগন্ধির কী আছে?" and confirm that only published products within the price appear, with live prices on the cards.

## Local and cloud

`npm run dev` always uses the local `DB_*`. The cloud commands (`cloud:status`, `cloud:copy`, `cloud:backup`, `cloud:restore`), `deploy:check` and the Render and Aiven steps are in [DEPLOY](../DEPLOY.md). Cloud settings live in the ignored `backend/.env.cloud`.

## Migration safety

1. `npm run db:migrate -- --status` first; it also verifies checksums of applied files.
2. Back up the app DB before applying: `mysqldump --single-transaction --routines --triggers <DB_NAME> > backup-YYYYMMDD.sql` (credentials via an option file or prompt, not the command line). The app user lacks PROCESS, so add `--no-tablespaces` (otherwise mysqldump warns; the dump is complete either way).
3. MySQL DDL auto-commits. Write each migration so that a partial failure can be completed by a follow-up migration; document the manual recovery in the migration header.
4. Never edit an applied migration; add a new numbered file (next: `0021`).
5. Dev DB is at 0020 (0016–0020 applied 2026-12-17, each after a backup). Pre-0020 dump: `nexops_dev-before-0020-20261217T124808Z.sql`. Pre-0019 dump: `nexops_dev-before-0019-20261217T121554Z.sql`. Backups live in `D:\NexOps AI\db-backups\` (outside the repo); restore one with `mysql <DB_NAME> < file.sql` into an empty database.

## Visual evidence

- Admin baseline (E00): `screenshots/commerce-e00/admin-baseline/{desktop 1440,laptop 1024,tablet 768,mobile 390}/*.png`, copied from the E2E run. `screenshots/` is git-ignored.
- Captures may be taken mid entrance animation (160–320 ms). For reviews, emulate `prefers-reduced-motion` or wait for animations to finish.
- E01 storefront admin: `screenshots/commerce-e01/storefront-{settings,products}-{360,375,390,768,1024,1440,1920}.png` from `tests/e2e/storefront.spec.js` (reduced motion, toasts cleared). The four-width admin sweep in `ui.spec.js` now includes `/storefront`.

- E02 customer storefront: `screenshots/commerce-e02/{elora-home,elora-catalog,elora-product,elora-product-sold-out,elora-cart-drawer,elora-cart,noksha-home,noksha-catalog}-{360…1920}.png` plus `elora-menu-390.png`, from `tests/e2e/storefront-shop.spec.js`. Test images are generated PNGs with a centred square, so crops show whether the subject stays in frame.

- E03 checkout: `screenshots/commerce-e03/{checkout,confirmation,tracking}-{360…1920}.png` and `admin-order-detail-{1440,390}.png`, `admin-orders-{1440,390}.png`, from `tests/e2e/storefront-checkout.spec.js`.

- E04 website chat: `screenshots/commerce-e04/{chat-empty,chat-answer}-{360…1920}.png`, `chat-open-mobile-375.png`, `chat-keyboard-375x420.png` (shrunken viewport standing in for a phone keyboard) and `inbox-website-1440.png`, from `tests/e2e/storefront-chat.spec.js`.

## Prompt pack location

Prompts refer to `NexOps_Commerce/CONTRACT.md`, but the pack currently sits at `NexOps_Commerce/NexOps_Commerce/`. It is untracked; Prettier flags 5 of its files, so `npm run lint` (and CI) fail if it is committed as is. Options: move it up one level and add `NexOps_Commerce/` to `.prettierignore`, or keep it uncommitted.

## E05 · Business reports

No migration or new configuration. Open AI Assistant → Ask AI → Business reports, or use Ask AI from Orders, Inventory, Finance, Products or Customers. Choose a range or use a relative phrase. For an unpaid COD checkout, ask “আজ কত টাকার অর্ডার এসেছে?” and compare View orders with the order value, not the marked-paid amount. Test stock movements and profit as a manager; an agent must not receive either. Switch businesses and verify the prior question and result disappear.

The report works without a provider. Optional commentary uses the existing owner disclosure, `AI_PROVIDER`, `AI_MODEL`, `GROQ_API_KEY` and shared daily quota. On an authorized test business, check that a live response selects applicable commentary; a disabled provider or exhausted quota must still return the exact report. Do not enable the live provider in automated tests.

Browser evidence: `screenshots/commerce-e05/copilot-{360,375,390,768,1024,1440,1920}.png` from the checkout spec on Edge.

## E06 · External stores

1. Back up before applying 0020. Keep `COMMERCE_ENCRYPTION_KEY` (32 random bytes in standard base64) in the private backend environment or a secret manager. Back it up separately. Never replace an active key without re-encrypting stored credentials and pending events. The local dev key has been initialized. Restart the backend after environment changes. Without the key, store setup and imports are off.
2. Custom API: Integrations → Custom API. See the [signed request example](./EXTERNAL_STORES.md). For WooCommerce, add the authorized test shop to `WOO_ALLOWED_ORIGINS` (comma-separated exact public HTTPS origins without a trailing slash). Enter read-only consumer credentials only in the owner setup form. Save the one-time signing secret privately in the shop’s webhook settings. Use a publicly reachable HTTPS endpoint for real webhooks. Do not send secrets in chat.
3. On a dedicated test shop, preview one SKU, confirm its mapping, submit one controlled order, and compare its stored price, shipping and single stock decrement. Redeliver and reconcile by ID. Confirm no second movement, then disconnect and verify subsequent signed deliveries fail. This consumes test inventory. No shop is authorized or connected here; live verification remains outstanding.
4. Automated evidence: `backend/tests/external.test.js`, `backend/tests/db/external.test.js`, `tests/e2e/external-stores.spec.js`. Edge screenshots: `screenshots/commerce-e06/stores-{360,375,390,768,1024,1440,1920}.png`. E2E uses an isolated encryption key and empty Woo allowlist, no provider credentials.

## E07 · Order operations and demo data

1. **Migration.** Back up `nexops_dev`, then apply `0021_order_operations` (`npm run db:migrate`). Check that `npm run db:migrate -- --status` shows 21 applied, 0 pending. Existing orders keep their data; their tracking pages simply have no recorded step dates.
2. **Payments.** Cash on delivery only. Staff record what happened on the order (Record payment received, Record refund); NexOps never collects, holds or returns money.
   - Online payment is disabled because no approved gateway or sandbox credentials were supplied.
   - Adding a gateway needs a provider adapter, server-created payment intents, signed callbacks with amount, currency and reference checks, idempotent settlement, and a verified refund flow (see E07.md). None of this is built.
3. **Delivery.** Manual. Staff type the courier or rider and a tracking code on the order, and shoppers see them on the tracking page. There is no courier API.
4. **Demo data.** Run `DEMO_PASSWORD='<12+ characters>' npm run demo:seed -w backend`. It seeds two businesses into the DB_* database:
   - Elora at `/store/elora-demo`, owner `owner@elora-demo.example.com`
   - Noksha at `/store/noksha-demo`, owner `owner@noksha-demo.example.com`

   The script refuses production, and refuses remote hosts unless given `--allow-remote`. It never prints the password, and it skips any business whose demo owner already exists. Product pictures are generated illustrations saved to `MEDIA_LOCAL_DIR`; use real photos for a customer-facing demo.

5. **Messenger product links.** These need a published store, store-visible in-stock products and the existing AI setup. To check them on a test Page:
   - Ask about a stocked product inside the 24-hour window. The draft should end with a link that opens the product page.
   - Unpublish the store. The links should disappear.
6. **Automated evidence.**
   - Tests: `backend/tests/db/orderOps.test.js`, `backend/tests/ai.test.js` (links), `frontend/src/features/orders/Operations.test.jsx`, `frontend/src/features/store/Checkout.test.jsx`, `tests/e2e/commerce-operations.spec.js`.
   - Screenshots: `screenshots/commerce-e07/{admin-order-paid,tracking-delivered,analytics,customer-history,activity}-{360…1920}.png`.

## E08 · Release checks, data handling and deployment

The full release evidence, external requirements, backup/restore and migration steps are in [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md). Commands added in E08:

| Purpose                                                                                        | Command                                                                           |
| ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Rehearse migrations on a copy of a real dump (writes only to `TEST_DB_*`)                      | `npm run db:rehearse -w backend -- --dump=<path to mysqldump .sql>`               |
| Store page performance (build first; uses `TEST_DB_*`, port 4300, seeds the demo stores there) | `npm run build`, then `PLAYWRIGHT_CHANNEL=msedge node tests/perf/storeVitals.mjs` |

- **New optional variable:** `WEB_DIST_DIR`, the absolute path of `frontend/dist`. The API then also serves the app, with server-rendered store share previews. Startup fails if `index.html` is missing.
- **Production now also requires** `MEDIA_LOCAL_DIR` and `TRUST_PROXY_HOPS` ≥ 1.
- **Hourly retention job.** The API process prunes handled Meta webhook text after 1 day, handled webhook rows after 30 days, and sessions 30 days after expiry or revocation (`backend/src/db/retention.js`), alongside website chat retention.
- **Erasing a customer's personal details:** the owner uses Customers › View › Erase personal details (API: POST `/businesses/:id/customers/:id/erase` with `{"confirm":"ERASE"}`, owner only). It is refused while one of the customer's orders is in progress.
- **Migration `0022_performance_indexes`** is additive (indexes only). It is applied to `nexops_test`. Apply it to `nexops_dev` only with approval, after a backup.

## Commerce 2.2 · baseline and audit (E00)

- The 2.2 pack is at `NexOps_Commerce_22/` (untracked). Don't load `reference/e-commerce-website.html` (15 MB) into an editor or prompt. Open it in Edge, or grep `reference/NOVARA-source.txt` for specific strings.
- Until E01 adds `NexOps_Commerce_22/` to `.prettierignore`, `npm run lint` reports the pack's files. Treat that as baseline noise.
- Known flaky test: frontend `routes.test.jsx › lets the owner open analytics` (stale `/analytics` mock). Rerun before treating a failure as new.
- Reference screenshots come from a scratch Playwright script using `chromium.launch({ channel: 'msedge' })` and `file://`. Save them to `screenshots/commerce22-e00/reference/`.
- To inspect the dev DB, run `SET SESSION TRANSACTION READ ONLY` first and use SELECT only. Never link Pages or grant SKUs by script.

## Commerce 2.2 · E01 migration 0023 (shared store)

- Additive only. Back up first, as for every migration (`mysqldump --single-transaction --no-create-db --no-tablespaces`), then run `npm run db:migrate`.
- Rollback after success. Nothing outside the new tables changes, so no source product, stock, channel or order data is lost.
  1. Drop `listing_page_promotions`, `collection_listings`, `store_listings`, `store_page_links` and `collections`, in that order.
  2. `ALTER TABLE products DROP FOREIGN KEY fk_products_family, DROP INDEX uq_products_family_variant, DROP COLUMN variant_key, DROP COLUMN variant_options, DROP COLUMN family_id, DROP COLUMN brand`.
  3. Drop `product_families`.
  4. `DELETE FROM schema_migrations WHERE version = '0023'`.
- Live Page linking needs the Messenger token key (`TOKEN_ENCRYPTION_KEY` or `CHANNEL_TOKEN_ENCRYPTION_KEY`) and Pages connected through Meta OAuth. Without them, "Check Page" reports that the check is unavailable and nothing is linked.
- Nothing links Pages or grants SKUs automatically. The owner does it in Storefront › Pages and Storefront › Shared items.

## Commerce 2.2 · E01B migration 0024 (store editor)

- Additive only. Back up first (`mysqldump --single-transaction --no-create-db --no-tablespaces`), then run `npm run db:migrate`. Stores keep their current look until an owner publishes a theme.
- Rollback after success. Published themes are lost; no product, order or listing data is touched.
  1. `ALTER TABLE storefronts DROP FOREIGN KEY fk_storefronts_draft_revision, DROP FOREIGN KEY fk_storefronts_published_revision, DROP FOREIGN KEY fk_storefronts_theme_published_by`.
  2. `ALTER TABLE storefronts DROP COLUMN draft_revision_id, DROP COLUMN published_revision_id, DROP COLUMN theme_published_at, DROP COLUMN theme_published_by_user_id`.
  3. Drop `storefront_revision_media`, then `storefront_revisions`.
  4. `DELETE FROM schema_migrations WHERE version = '0024'`.
- The editor is at Storefront › Store editor. Managers can save drafts; only owners publish. To undo a bad publish, open Versions, restore the earlier version, then publish.

## Commerce 2.2 · E01C migration 0025 (customer accounts)

- Additive only. Back up first (`mysqldump --single-transaction --no-create-db --no-tablespaces`), then run `npm run db:migrate`.
- Rollback after success: customer accounts, sessions and saved addresses are lost; no order, CRM or staff data is touched.
  1. Drop `customer_addresses`, `customer_tokens`, `customer_sessions`, then `customer_accounts`.
  2. `DELETE FROM schema_migrations WHERE version = '0025'`.
- **Account email.**
  - Development defaults to `MAIL_TRANSPORT=outbox`. Messages are written as `.eml` files to `backend/storage/mail-outbox` (git-ignored; set `MAIL_OUTBOX_DIR` to change it). Open them in any mail client to follow verification and reset links.
  - Tests use `disabled` unless they inject a transport. Production refuses `outbox`.
  - Live delivery needs a provider transport, an approved sender (`MAIL_FROM`) and the public `APP_ORIGIN`.
- **Settings.** All optional:
  - `CUSTOMER_SESSION_DAYS` (default 30)
  - `CUSTOMER_SESSION_IDLE_DAYS` (default 14)
  - `CUSTOMER_REGISTRATIONS_PER_HOUR` (default 10 per IP)
- **Support.** To end a shopper's sessions, run `UPDATE customer_sessions SET revoked_at = UTC_TIMESTAMP(3), revoked_reason = 'logout' WHERE account_id = ? AND revoked_at IS NULL`. The shopper can also reset the password, which ends every session.

## Commerce 2.2 · E02 migration 0026 (signed-in cart and wishlist)

- Migration status: applied to `nexops_test` and `nexops_dev` (26 applied, 0 pending).
- Pre-apply backup and command:
  - `mysqldump --single-transaction --no-create-db --no-tablespaces nexops_dev > D:\NexOps AI\db-backups\nexops_dev-before-0026-<UTC timestamp>.sql`
  - Then, only after approval, `npm run db:migrate`.
- Rollback after success:
  1. Stop traffic or the API before DDL.
  2. Drop `customer_wishlists`, then `customer_carts`.
  3. `DELETE FROM schema_migrations WHERE version = '0026'`.
  4. Restart with a build that no longer calls the three `/account/shopping` routes. Guests keep the local cart/wishlist; signed-in server snapshots are lost.
- Visual evidence: `screenshots/commerce22-e02/`; capture 390 and 1440 px plus overflow sweeps at 360, 375, 390, 768, 1024, 1440 and 1920 px.

## Commerce 2.2 · E02B migration 0027 (promotions, reviews, content)

- Additive: `promotions`, `promotion_targets`, `product_reviews`, `product_questions`, `store_content`, `contact_messages`, `newsletter_subscribers`. No existing table changes and no new environment variables.
- Migration status: applied to `nexops_test` and `nexops_dev` (27 applied, 0 pending).
- Pre-apply backup and command (ask first):
  - `mysqldump --single-transaction --no-create-db --no-tablespaces nexops_dev > D:\NexOps AI\db-backups\nexops_dev-before-0027-<UTC timestamp>.sql`
  - `npm run db:migrate`
- Rollback (loses anything written to these tables; export them first if it matters):
  1. Deploy the pre-E02B code.
  2. `DROP TABLE promotion_targets, promotions, product_reviews, product_questions, store_content, contact_messages, newsletter_subscribers;`
  3. `DELETE FROM schema_migrations WHERE version = '0027';`
  - A published theme that contains a `reviews` or `newsletter` block fails validation in the old code: restore an earlier theme revision in the store editor before step 1.
- A failed partial apply leaves some of the tables (MySQL DDL is not transactional): drop the ones it created, then re-run.
- Newsletter and account mail use `MAIL_TRANSPORT`. No live provider is approved, so delivery is reported as unverified.

## Commerce 2.2 · E03 migration 0028 (checkout, mixed carts, redemptions)

- Additive: columns on `storefronts`, `storefront_delivery_options`, `orders`, `order_items` and `inventory_movements`, one more `order_events.kind` value, and the new table `promotion_redemptions`. No existing row is rewritten. No new environment variables; guest tracking settings are under "Guest checkout settings" above.
- Defaults keep old behavior: guest checkout stays on, delivery options become `standard`, and older order lines (`source_business_id` NULL) belong to the order's own business.
- Migration status: applied to `nexops_test` and `nexops_dev` (28 applied, 0 pending). Backup: `D:\NexOps AI\db-backups\nexops_dev-before-0028-20261225T201413Z.sql`.
- Pre-apply backup and command (ask first):
  - `mysqldump --single-transaction --no-tablespaces nexops_dev > D:\NexOps AI\db-backups\nexops_dev-before-0028-<UTC timestamp>.sql`
  - `npm run db:migrate`
- Rollback. Back up first: it loses which business stocked each mixed-cart line, who may see signed-in orders, and coupon uses. Do not roll back while a mixed order is open, because the old code would restock its lines to the wrong business.
  1. Deploy the pre-E03 code. A published theme with a `sale` block fails validation there: restore an earlier theme revision first.
  2. `DROP TABLE promotion_redemptions;`
  3. `ALTER TABLE inventory_movements DROP FOREIGN KEY fk_inventory_order_item, DROP KEY ix_inventory_order_item, DROP COLUMN order_item_id;`
  4. `ALTER TABLE order_items DROP FOREIGN KEY fk_order_items_source_product, DROP CHECK ck_order_items_returned, DROP CHECK ck_order_items_discount, DROP KEY ix_order_items_source, DROP COLUMN source_business_id, DROP COLUMN listing_id, DROP COLUMN variant_options, DROP COLUMN discount, DROP COLUMN returned_quantity, DROP COLUMN packed_at;`
  5. `ALTER TABLE orders DROP FOREIGN KEY fk_orders_customer_account, DROP FOREIGN KEY fk_orders_referral_link, DROP KEY ix_orders_account, DROP KEY ix_orders_referral, DROP COLUMN customer_account_id, DROP COLUMN referral_link_id, DROP COLUMN referral_name, DROP COLUMN delivery_kind;`
  6. `ALTER TABLE storefront_delivery_options DROP COLUMN kind;` and `ALTER TABLE storefronts DROP COLUMN guest_checkout;`
  7. `DELETE FROM order_events WHERE kind = 'return';` then `ALTER TABLE order_events MODIFY COLUMN kind ENUM('status','payment','delivery') NOT NULL;`
  8. `DELETE FROM schema_migrations WHERE version = '0028';`
- A failed partial apply: drop `promotion_redemptions` and whichever columns, keys and constraints exist, then re-run.
- To stop a campaign at once, pause it in Storefront → Promotions. To stop all store orders, turn off cash on delivery in Store settings.

## Commerce 2.2 · E04 migration 0029 (account chats, Page AI scope)

- Additive: two columns on `web_chat_sessions`, one on `store_page_links`, one on `ai_knowledge`. No existing row is rewritten and no new environment variables; chat settings are under "Website chat settings" above.
- Defaults keep old behavior, with one exception: a Page with promoted items now recommends only those items (E04 rule). Turn on Storefront → Pages → "Recommend the whole store" to widen it.
- Migration status: applied to `nexops_test`, then to `nexops_dev` with approval. Backup: `D:\NexOps AI\db-backups\nexops_dev-before-0029-20261225T204441Z.sql` (57 tables, dump footer present). Any other database needs it before the E04 backend runs there: without it chat, Page links and AI knowledge fail.
- Rollback rehearsed on `nexops_test` with steps 2–6 below, then re-applied: same schema, no chat or message lost.
- Backup and command used:
  - `mysqldump --single-transaction --no-tablespaces nexops_dev > D:\NexOps AI\db-backups\nexops_dev-before-0029-<UTC timestamp>.sql`
  - `npm run db:migrate`
- Rollback. Back up first: it loses which account a chat belongs to and which Page an answer is for. Chats saved to an account can no longer be opened by the shopper, only by staff, and deleting the account no longer deletes them; retention still does.
  1. Deploy the pre-E04 code.
  2. `UPDATE ai_knowledge SET active = FALSE WHERE channel_id IS NOT NULL;` (otherwise Page-only answers would be used everywhere)
  3. `ALTER TABLE ai_knowledge DROP FOREIGN KEY fk_ai_knowledge_channel, DROP KEY ix_ai_knowledge_channel, DROP COLUMN channel_id;`
  4. `ALTER TABLE store_page_links DROP COLUMN ai_whole_store;`
  5. `ALTER TABLE web_chat_sessions DROP FOREIGN KEY fk_web_chat_sessions_account, DROP CHECK ck_web_chat_sessions_account, DROP KEY ix_web_chat_sessions_account, DROP COLUMN customer_account_id, DROP COLUMN account_linked_at;`
  6. `DELETE FROM schema_migrations WHERE version = '0029';`
- A failed partial apply: drop whichever of those columns, keys and constraints exist, then re-run.
- To stop the website assistant at once, turn off Storefront → Customer chat. To stop Messenger AI, turn it off on the AI Assistant page.

## Commerce 2.2 · E05 migration 0030 (return reasons)

- Additive: `order_events.return_reason` and `order_events.returned_units`. Earlier returns keep NULL and appear as "Not recorded". No new environment variables.
- Migration status: applied to `nexops_test`, then to `nexops_dev` with approval. Backup: `D:\NexOps AI\db-backups\nexops_dev-before-0030-20261225T210455Z.sql` (57 tables, dump footer present). Any other database needs it before the E05 backend runs there: without it order details, status changes and returns fail.
- Backup and command used:
  - `mysqldump --single-transaction --no-tablespaces nexops_dev > D:\NexOps AI\db-backups\nexops_dev-before-0030-<UTC timestamp>.sql`
  - `npm run db:migrate`
- Rollback. Back up first: recorded reasons are lost; returned quantities, stock and notes stay.
  1. Deploy the pre-E05 code.
  2. `ALTER TABLE order_events DROP COLUMN return_reason, DROP COLUMN returned_units;`
  3. `DELETE FROM schema_migrations WHERE version = '0030';`
- To check the reports: AI Assistant → Ask AI → More reports. Every row opens the orders it counted. The reports work with `AI_PROVIDER` empty.

## Commerce 2.2 · E06 migration 0031 (external variants and shared stock)

- `external_mappings`: adds `variant_id`, `source_business_id`, `listing_id`; the primary key now includes the variant, and the product foreign key follows the stock-owning business. Existing mappings get their own business as source; nothing else about them changes. No new environment variables.
- Migration status: applied to `nexops_test`, and to `nexops_dev` on 2026-12-26 with the user's approval. Backup first: `D:\NexOps AI\db-backups\nexops_dev-before-0031-20261225T212447Z.sql` (57 tables, dump footer present). Dev after: 31 applied, 0 pending; every table kept its row count. The E06 backend needs 0031.
- Rollback. Back up first: variant mappings and mappings to shared items are removed, so orders with those items fail until they are mapped again. Imported orders and stock stay.
  1. Stop the backend, then deploy the pre-E06 code.
  2. `DELETE FROM external_mappings WHERE variant_id <> '' OR listing_id IS NOT NULL;`
  3. `ALTER TABLE external_mappings DROP FOREIGN KEY fk_external_mapping_source, DROP FOREIGN KEY fk_external_mapping_listing, DROP KEY fk_external_mapping_source, DROP KEY fk_external_mapping_listing, DROP CHECK ck_external_mappings_source;`
  4. `ALTER TABLE external_mappings DROP PRIMARY KEY, ADD PRIMARY KEY (connection_id, remote_id), DROP COLUMN variant_id, DROP COLUMN listing_id, DROP COLUMN source_business_id, ADD CONSTRAINT fk_external_mapping_product FOREIGN KEY (business_id, product_id) REFERENCES products (business_id, id);`
  5. `DELETE FROM schema_migrations WHERE version = '0031';`
- Live check with an authorized WooCommerce test shop (never a customer's): set `WOO_ALLOWED_ORIGINS` and `COMMERCE_ENCRYPTION_KEY`, connect with read-only keys, map one variation, place one test order, confirm one local order and one stock movement, then press Check recent orders and confirm it reports it as already received.

## Commerce 2.2 · E08 release checks

No migration and no new environment variable. Results, external requirements and the release decision: [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md).

- **Query speed:** `npm run db:migrate -w backend -- --target=test`, then `node tests/perf/queryBench.mjs`. It needs an empty test database, refuses one with businesses in it, and removes its rows. Takes about 30 seconds.
- **Browser suite in parts:** `npx playwright test --shard=1/5`. Parts can run together only with their own test database and their own `E2E_API_PORT` and `E2E_WEB_PORT`. CI does this.
- **"Database schema is behind this build" in the log:** the server started before the migrations. Back up, run `npm run db:migrate`, restart.
- **A shopper asks to be forgotten:** they delete their account under Sign-in and security. The owner then uses Customers › View › Erase personal details, which clears the delivery details on their orders, and also the account, contact messages and newsletter entry with the same email. It is refused while an order is in progress.
- **One contact message:** Inbox › Contact › Delete (owner or manager).
- **Database errors in the log** show a code and a place only. To see the statement, reproduce it on a test database.

## Commerce 2.2 · E07 migration 0032 (requests, part refunds, order emails)

- Additive: three tables (`order_requests`, `order_request_items`, `order_notifications`) and columns on `orders`, `order_events`, `storefronts` and `customer_accounts`. Orders already refunded in full get `refunded_amount = total`; no other row changes. No new environment variables.
- Migration status: applied to the test databases, and to `nexops_dev` on 2026-12-26 with the user's approval. Backup first: `D:\NexOps AI\db-backups\nexops_dev-before-0032-20261226T121038Z.sql` (57 tables, dump footer present). Dev after: 32 applied, 0 pending; every existing table kept its row count. The E07 backend needs 0032.
- After the upgrade every store accepts return requests for 7 days after delivery. Change it under Storefront → Checkout.
- Order emails follow `MAIL_TRANSPORT`. To see why one was not sent: `SELECT event_key, state, attempts, outcome FROM order_notifications WHERE order_id = ?;`
- Rollback. Back up first: requests, answers, part refund amounts and email choices are lost. Orders, payments, stock and timelines stay; a part refund stays in the timeline without its amount.
  1. Stop the backend, then deploy the pre-E07 code.
  2. `DROP TABLE order_notifications, order_request_items, order_requests;`
  3. `ALTER TABLE orders DROP CHECK ck_orders_refunded, DROP COLUMN refunded_amount;`
  4. `ALTER TABLE order_events DROP COLUMN amount;`
  5. `ALTER TABLE storefronts DROP COLUMN return_window_days;`
  6. `ALTER TABLE customer_accounts DROP COLUMN notify_order_updates, DROP COLUMN notify_request_updates;`
  7. `DELETE FROM schema_migrations WHERE version = '0032';`
