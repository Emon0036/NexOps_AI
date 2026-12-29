# NexOps Commerce: progress

Commerce 2.2 entries come first. The Commerce 2.0 history (E00–E08) follows below them, unchanged.

## Ready for Render and Aiven: PASS (2026-12-27); 0033 applied to test and dev, nothing published

Owner request: keep the local database for development and use a cloud one for the live site. Steps for the owner: [DEPLOY](../DEPLOY.md).

- `npm run dev` always uses the local `DB_*`. The live site gets its settings from Render (`render.yaml`). Cloud commands read the ignored `backend/.env.cloud`: `cloud:status`, `cloud:copy`, `cloud:backup`, `cloud:restore`. There is deliberately no way to run local code on the cloud database.
- Migration `0033_media_blobs` (additive) and `MEDIA_STORAGE_DRIVER=database`: photos live in the database, because Render's disk is wiped at each deploy. Applied to `nexops_dev` with the owner's approval after a backup (`nexops_dev-before-0033-20261226T193222Z.sql`); every existing row count stayed the same. Local development keeps using the folder.
- New settings: `DB_CA_CERT` (certificate as text) and `CLIENT_IP_HEADER` (Cloudflare's visitor address).
- `migrate --allow-newer` lets Render roll back to a release older than the database.
- `npm run deploy:check`: secret scan, lint, all tests, build, cloud backup.
- Checks: backend 201/201; DB suite 375/375; frontend 202/202; Playwright (Edge) 108/108 plus session setup. Copy, second-copy refusal, backup, rollback and a production start were rehearsed on MySQL 8.4 with Aiven's defaults and a private CA. The local data and photos were copied to Aiven (MySQL 8.4.13) on 2026-12-27 with every row count matching. Render: not tried yet.
- Open: the GitHub repository `Emon0036/NexOps_AI` is public (no secret found in files or history), and all Commerce work is still uncommitted.

## Owner records and Excel downloads: PASS (2026-12-26); no migration

Owner request. Details: [architecture](./ARCHITECTURE.md), "Owner records".

- Customers has two new tabs: **Registered accounts** and **Cancelled orders** (by customer, with who asked and why). Products has **Sold** and **Defective**.
- Each list downloads as an Excel file; Sold also has a file with every sale. Owners and managers only, and each download appears in the activity log.
- Customers and Products now have page buttons. Before, only the first 20 rows could be seen.
- Inventory suggests adjustment reasons, so damaged stock reaches the Defective list.
- The store's privacy text should say that account details are kept. This is the owner's to write.
- Checks: lint and build PASS; backend 189/189; DB suite 368/368; frontend 202/202; Playwright (Edge) 108/108 plus session setup. The files were opened in Excel. Pictures: `screenshots/owner-records`.

## Dashboard and sign-in in the store's look: PASS (2026-12-26); no migration

Owner request. The admin now uses the NOVARA look, light and dark. This replaces the older rule that the admin theme stays separate.

- Tokens live in `frontend/src/index.css`. `--c-primary` is the accent as text or line; `bg-primary` uses `--c-primary-fill`, the accent behind white text. Shared parts are in `shared/ui`, the shell in `layouts`.
- Fonts: Fraunces for headings, Plus Jakarta Sans for the rest (was Inter).
- Business tiles take their colour from a new warm list, so existing businesses change colour.
- Fixed: Escape in an open styled select also closed the dialog around it (`useFocusTrap.js`, tested).
- Checks: lint and build PASS; frontend 197/197; Playwright (Edge) 107/107 plus session setup. No backend file changed. Pictures: `screenshots/dashboard-novara`.

## 2.2 · Shop page layout fixes: PASS (2026-12-26); no migration

Owner feedback on the product list. This departs from the reference where noted.

- On screens at least 901 × 560 px, products scroll in their own pane (`.n-results`, `usePaneScroll.js`). The filters stay still and the footer comes after the last product. Smaller screens scroll the whole page.
- The title, count, sort and view switch share one row beside the filters.
- All product photos have one height (the reference alternates two).
- Store select menus are drawn in the store style with `appearance: base-select`. Browsers without it open their own menu.
- Checks: lint and build PASS; frontend 196/196; Playwright (Edge) 107/107 plus session setup. Backend and DB suites were not rerun, because no backend file changed.

## 2.2 · NOVARA design match: PASS (2026-12-26); no migration

The store pages now follow the reference. Release stays BLOCKED on the external items only.

**Changes and migration IDs.** No migration; the head stays 0032. `nexops_dev` was not touched.

- All store pages, the account, chat launcher and the brand preview use the NOVARA layout. New: dark mode switch, quick view, search suggestions, shop menu, phone bottom bar, filter panel, product tabs, back to top.
- API: `GET /storefronts/:slug/facets` (filter counts), `rating` on catalog items, `serverTime` on the sale section.
- Default home order: hero, categories, newest, delivery. The old default accent `#2b4c7e` is treated as "not chosen" and shows the NOVARA terracotta. The Modern/Editorial choice was removed from the settings form; the field stays in the API.
- Fixed: shoppers registering at the same moment could deadlock and get a 500 (older bug).
- Store styles name the layer order themselves, because their file can load before `index.css`.
- Speed: see the checklist, section 3.

**Commands and outcomes.**

- `npm run lint`, `npm run build`: PASS. `npm audit`: 0 vulnerabilities.
- `npm test`: backend 181/181; frontend 196/196.
- DB suite: 361/361 as 5 shards on private scratch MySQL 8.0 servers. Only frontend files changed after that run.
- Playwright (Edge): 107/107 plus session setup, as 5 shards.

**UI evidence.** `screenshots/commerce22-novara/`: `compare/` (reference left, store right, 390 and 1440), `states/` (other pages and dark mode), `computed-styles.txt`. Exceptions: [release checklist](./RELEASE_CHECKLIST.md), section 3.

**Integration evidence.** Fixture only, as in E08.

**Blockers.** The external items listed under E08.

**Next action.** The owner reviews the look and provides the external items. Next migration: 0033.

## 2.2 · E08 · Security, privacy and release checks: BLOCKED for release (2026-12-26); no migration

All automated checks pass and no critical or high security issue is open. Release is blocked by external items, and by the store design, which does not match the mandatory reference. Details: [release checklist](./RELEASE_CHECKLIST.md).

**Changes and migration IDs.** No migration; the head stays 0032. `nexops_dev` was not touched.

- Privacy: shoppers can delete their account; owner erasure covers the account, contact messages and newsletter; contact messages can be deleted.
- Security: four medium and several low findings fixed (checklist section 2).
- Speed: catalog query 59 → 14 ms on 20,000 products; store pages 5.4 → 3.7 s on a slow phone profile; compressed scripts and styles.
- Accessibility: audit with contrast check on the 2.2 pages; dashboard colours and one missing heading fixed.
- Fixed: public stores did not load their default title font. The preset now uses Fraunces.
- CI: dependency audit, five browser shards, longer limits. Never run, because there is no Git remote.

**Commands and outcomes.**

- `npm run lint`, `npm run build`: PASS. `npm audit --omit=dev`: 0 vulnerabilities.
- `npm test`: backend 181/181; frontend 192/192.
- DB suite: 358/358 as 5 shards on private scratch MySQL 8.0 servers.
- Playwright (Edge): 107/107 plus session setup, as 5 shards with separate databases; the accessibility audit had 0 findings
- Upgrade rehearsal from the oldest (15 migrations) and newest (31) dev backups to 0032: PASS, every row kept.
- `queryBench.mjs`, `storeVitals.mjs` and a start with production settings: checklist sections 1 and 3.

**UI evidence.** `screenshots/commerce22-e08/`: reference and store home at 390 and 1440. Account deletion: `screenshots/commerce22-e01c/delete-*`. The other 2.2 folders were refreshed by the final run.

**Integration evidence.** Fixture only. Live Meta, WooCommerce, email and AI: unverified.

**Blockers.** External: HTTPS host and domain, production database, durable media folder, production secrets, Meta review, email provider, AI key, privacy notice. Names: `APP_ORIGIN DB_* MEDIA_LOCAL_DIR WEB_DIST_DIR TRUST_PROXY_HOPS JWT_ACCESS_SECRET CSRF_SECRET COMMERCE_ENCRYPTION_KEY TOKEN_ENCRYPTION_KEY META_APP_ID META_APP_SECRET META_WEBHOOK_VERIFY_TOKEN META_LOGIN_CONFIG_ID GROQ_API_KEY MAIL_TRANSPORT MAIL_FROM WOO_ALLOWED_ORIGINS`. Internal: the NOVARA design match.

**Next action.** The owner decides whether to match the NOVARA reference before a pilot. Next migration: 0033.

## 2.2 · E07 · Orders after the sale, reports and Messenger links: PASS (2026-12-26); 0032 applied to test and dev

**Changes and migration IDs.**

- Migration `0032_order_requests` (additive): requests, request items, order email queue, part refund amounts, return window, email choices. Applied to the test databases, then to `nexops_dev` with the user's approval. Backup first: `D:\NexOps AI\db-backups\nexops_dev-before-0032-20261226T121038Z.sql` (57 tables, dump footer present). Dev after: 32 applied, 0 pending; every existing table kept its row count.
- Customers can ask to cancel or return, withdraw, print a receipt, order again through a fresh quote, and choose their order emails.
- Staff answer requests with a message, record items as received, and record part refunds. Orders gained Page, category, fulfillment and delivery filters and an open-request notice. The return window is a store setting.
- Paid revenue, profit, the overview and the copilot are net of recorded part refunds.
- Messenger AI may link a published collection with stock, from the Page that promotes it.
- Fixed: two saves of one customer's cart at the same moment could deadlock and answer 500.
- Fixed: the business overview counted unpaid legacy COD orders as revenue.

**Commands and outcomes.**

- `npm run lint`: PASS. `npm run build`: PASS.
- `npm test`: backend 177/177; frontend 191/191.
- DB suite: 344/344 in 27 files, as 5 parallel shards on private scratch MySQL 8.0 servers. `orderRequests.test.js` also ran on `nexops_test`: 15/15.
- Playwright (Edge): 107/107 plus session setup, as 5 shards with separate databases.
- Rollback of 0032 and of 0031 rehearsed on a scratch database with demo data, then re-applied: same schema each time, no order or event lost. The demo seed (two isolated owners) ran on 0032.

**Acceptance checks.**

| Check                                                                                             | Where                                              |
| ------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| Demo order: two items, one fee, ৳2,580; return of the shirt moves only its stock; unrelated owner | `order-requests.spec.js`                           |
| Partial return, denied and repeated answers, simultaneous approval, withdrawal, request limit     | `orderRequests.test.js`                            |
| Duplicate event, failed send, crashed sender, choices off, unconfirmed address, mail off          | `orderRequests.test.js`                            |
| Unavailable payment provider: card is refused, refunds are records only                           | `orderRequests.test.js`                            |
| Page unlinked and linked again: same receipts and source; collection links only from its own Page | `orderRequests.test.js`                            |
| Checkout → admin → stock → tracking → analytics; existing Messenger tests                         | `commerce-operations.spec.js`, `messenger.test.js` |

**UI evidence.** `screenshots/commerce22-e07/`: return-form, account-order, email-choices, orders-request, orders-filters, admin-request, admin-refund and store-settings at 360, 375, 390, 768, 1024, 1440 and 1920, each checked for page overflow, and receipt-print. Routes: `/store/:slug/account/orders/:number`, `/store/:slug/account/profile`, `/app/:id/orders`, `/app/:id/storefront`.

**Integration evidence.** Fixture only. Emails go to the local outbox. Page links in the browser test are database fixtures; the unlink and relink test changes the link's state in the database, not through Meta. Live Meta, email and AI: unverified.

**Known limits.**

- Guests cannot send requests or get order emails; they use the tracking link and contact the store.
- An email can arrive twice if the server stops between sending and recording it.
- A part refund cannot be corrected downwards. No online payment, saved cards or courier booking: no provider is connected.
- A new request appears in Orders on refresh or when the tab regains focus, not live.

**Blockers.** None for this gate. No new environment variables.

**Next action.** E08 after approval. Next migration: 0033.

## 2.2 · E06 · Connected external stores: PASS (2026-12-26); 0031 applied to test and dev

**Changes and migration IDs.**

- Migration `0031_external_variants`: a mapping can name one remote variant and the business that stocks the item. Applied to `nexops_test` and, with the user's approval, to `nexops_dev`. Backup first: `D:\NexOps AI\db-backups\nexops_dev-before-0031-20261225T212447Z.sql`. Dev after: 31 applied, 0 pending; every table kept its row count.
- Variant mapping, shared-stock mapping, named conflicts and "Check recent orders". Details: [External stores v1](./EXTERNAL_STORES.md).

**Commands and outcomes** (before any E07 change).

- `npm run lint`: PASS. `npm run build`: PASS.
- `npm test`: backend 177/177; frontend 187/187.
- `npm run test:db` on `nexops_test`: 329/329 in 26 files.
- Playwright (Edge): 106/106 plus session setup, as 3 shards. A first attempt did not start because my test copy missed package files; no test had run.
- Rollback of 0031: rehearsed during E07 (above).

**Acceptance checks.** `external.test.js`, `externalShared.test.js`, `externalStores.test.jsx`, `external-stores.spec.js`.

**UI evidence.** `screenshots/commerce22-e06/` at the seven widths.

**Integration evidence.** Fixture only. Live WooCommerce: unverified; steps are in the runbook. Shopify has no adapter.

**Blockers.** None for this gate.

## 2.2 · E05 · Business copilot and operational reports: PASS (2026-12-26); 0030 applied to test and dev

**Changes and migration IDs.**

- Migration `0030_return_reasons` (additive): `order_events.return_reason`, `order_events.returned_units`. Applied to `nexops_test` by the suites, then to `nexops_dev` with the user's approval. Backup first: `D:\NexOps AI\db-backups\nexops_dev-before-0030-20261225T210455Z.sql` (57 tables, dump footer present). Dev after: 30 applied, 0 pending; every table kept its row count.
- New copilot reports: sales by source (Page, direct, staff, connected store) with a category view, paid/COD to collect/refunded, discount use, variant sell-through, return reasons.
- The daily summary now lists exact alerts: orders to confirm, delivered orders with cash to collect, sold out, running low.
- Every report row opens Orders with the filter it was counted with; Orders gained those filters.
- Staff can choose a reason when recording a return.
- Fixed: profit in the copilot and Analytics showed a supplying business's cost to staff with no access to that business. It is now marked incomplete.
- Browser tests share a second owner, created once in the setup, to stay within the sign-up and business-creation limits. The limits are unchanged.

**Commands and outcomes.**

- `npm run lint`: PASS. `npm run build`: PASS.
- `npm test`: backend 176/176; frontend 186/186.
- `npm run test:db`: 320/320 in 25 files. An earlier run was 317/320: two pinned migration counts and one pinned Analytics object, updated.
- `PLAYWRIGHT_CHANNEL=msedge npx playwright test`: 107/107.
- 0030 rollback on `nexops_test`: rehearsed with the runbook statements, then re-applied: same schema, no order event lost.

**Acceptance checks.**

| Check                                                                                                       | Where                                                                        |
| ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| "আজ কত টাকার অর্ডার এসেছে?" equals Orders for the same day and filter; order value apart from collected cash | `assistant.test.js`, `storefront-checkout.spec.js`                           |
| COD, paid, refunded, discounts and costs against hand-worked totals                                         | `copilotReports.test.js`, `assistant.test.js`                                |
| Shop revenue counted once across two Pages, direct, staff and connected orders                              | `copilotReports.test.js`                                                     |
| Staff without finance or inventory access; unrelated owner; tenant switching                                | `copilotReports.test.js`, `assistant.test.js`, `inventoryAssistant.test.jsx` |
| Hidden supplier cost and missing cost make profit incomplete                                                | `copilotReports.test.js`, `inventoryAssistant.test.jsx`                      |
| Empty period, provider failure, invalid AI answer, quota used up                                            | `copilotReports.test.js`, `assistant.test.js`                                |
| Rows and alerts open the orders they counted                                                                | `copilotReports.test.js`, `business-copilot.spec.js`                         |

**UI evidence.** `screenshots/commerce22-e05/`: record-return, daily, returns, sources and variants at 360, 375, 390, 768, 1024, 1440 and 1920 from `tests/e2e/business-copilot.spec.js`, each checked for page overflow. Routes: `/app/:id/ai?tab=ask`, `/app/:id/orders`, `/app/:id/analytics`.

**Integration evidence.** Fixture only: synthetic data, stubbed AI provider. Live AI commentary: unverified.

**Known limits.**

- Questions are matched to supported topics by wording; anything else gets a list of what can be asked.
- Money given back for part of an order is not recorded, so profit may be lower than shown; the report says so.
- Category sales use the product's current category. Returns before 0030 have no reason.
- The copilot does not prepare drafts; it links to the screen where the change is made.
- Reporting days are fixed to Asia/Dhaka.

**Blockers.** None for this gate. No new environment variables.

**Next action.** E06 after approval. Next migration: 0031.

## 2.2 · E04 · Website customer AI and unified support: PASS (2026-12-26); 0029 applied to test and dev

**Changes and migration IDs.**

- Migration `0029_store_chat_scope` (additive): `web_chat_sessions.customer_account_id` and `account_linked_at`, `store_page_links.ai_whole_store`, `ai_knowledge.channel_id`. Applied to `nexops_test` by the suites, then to `nexops_dev` with the user's approval. Backup first: `D:\NexOps AI\db-backups\nexops_dev-before-0029-20261225T204441Z.sql` (57 tables, dump footer present). Dev after: 29 applied, 0 pending; every table kept its row count.
- Chat belongs to the current visitor: a guest chat opens by its token, an account chat only through that account's live session, checked on every request. A guest chat joins an account only when the shopper agrees, and its token then stops working.
- Order questions are answered from the database, never by the AI provider. Someone else's order number and a made-up one get the same answer. Order numbers are removed from the history sent to the provider.
- Answers name the live policy or FAQ behind them; product cards link to real product pages.
- Page Messenger AI recommends the items promoted on that Page; the owner can allow the whole published store per Page. Answers in AI knowledge can be limited to one Page.
- Unified Inbox shows the signed-in shopper's name and the orders the chat showed them. Website messages never go to Meta.
- Fixed after reviewing screenshots: the Page AI switch described the off state while on; the latest message slipped out of view when the chat panel shrank.
- Test pins updated: routes, migrations, tables and keys, webchat AI helpers.

**Commands and outcomes.**

- `npm run lint`: PASS. `npm run build`: PASS.
- `npm test`: backend 176/176; frontend 184/184.
- `npm run test:db`: 311/311 in 24 files.
- `PLAYWRIGHT_CHANNEL=msedge npx playwright test`: 107/107, together with E05. Earlier full runs were 103/105 and 104/105: the new specs pushed the shared accounts over the hourly business and sign-up limits. They now share a second owner; the limits are unchanged.
- 0029 rollback rehearsed on `nexops_test` with the runbook statements, then re-applied: same schema, no chat or message lost.

**Acceptance checks.**

| Check                                                                                     | Where                                          |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Bangla price question returns only the published match, not the private product; no match | `webchat.test.js`                              |
| Provider timeout, human takeover, duplicate delivery                                      | `webchat.test.js`, `storefront-chat.spec.js`   |
| Phone keyboard: composer and end of chat stay in view                                     | `storefront-chat.spec.js`                      |
| Cart changes only when the shopper presses Add to cart                                    | `webchat.test.js`, `storefront-chat.spec.js`   |
| Customer A asks for customer B's order; logout closes the chat                            | `storeChat.test.js`, `store-assistant.spec.js` |
| Guest transcript saved only with permission                                               | `storeChat.test.js`, `store-assistant.spec.js` |
| Same question on both channels; expired link or revoked grant; no pooling across Pages    | `storeChat.test.js`                            |
| Chat text cannot change an order or the store                                             | `storeChat.test.js`                            |

**UI evidence.** `screenshots/commerce22-e04/`: 6 screens at 360, 375, 390, 768, 1024, 1440 and 1920 from `tests/e2e/store-assistant.spec.js`, each checked for page overflow. Routes: `/store/:slug` (chat), `/app/:id/inbox?channel=website`, `/app/:id/storefront` (Pages), `/app/:id/ai`.

**Integration evidence.** Fixture only: synthetic data, stubbed AI provider, fixture Page links. Live AI answers and live Messenger: unverified.

**Known limits.**

- A Page with promoted items now recommends only those by default, which is a change for existing Pages. A linked Page with none uses its own business's products.
- Order questions are recognized by wording patterns in English, Bangla and Banglish; an unusual phrasing goes to the assistant, which has no order data.
- 40 messages per chat, account chats included. The assistant searches the newest 300 items plus those on the page and in the cart.

**Blockers.** None for this gate. No new environment variables.

**Next action.** E05 after approval. Next migration: 0030.

## 2.2 · E03 · Checkout, orders and shared-stock fulfillment: PASS (2026-12-26); 0028 applied to test and dev

**Changes and migration IDs.**

- Migration `0028_order_checkout` (additive): guest-checkout setting, delivery kinds, order account, referral and delivery-kind columns, per-line stock source, options, discount, returned and packed fields, line-level stock movements, `return` events, `promotion_redemptions`. Applied to `nexops_test` by the suites, then to `nexops_dev` with the user's approval. Backup first: `D:\NexOps AI\db-backups\nexops_dev-before-0028-20261225T201413Z.sql` (56 tables, dump footer present). Dev after: 28 applied, 0 pending; every existing table kept its row count.
- Checkout: Shipping → Delivery → Payment → Review, cash on delivery, guest or signed in; Buy now without touching the cart; saved addresses used only when chosen and saved only when ticked; discount code; account-required mode.
- One order per mixed cart, owned by the selling store with one delivery fee. Stock comes from each owning business in one transaction. Offers, quantity limits and coupon uses are applied atomically; promotions can now be activated and paused, and the `sale` block is on.
- My orders and order pages; both stay readable for their customer after the store closes.
- Dashboard: order source, Page referral, stock owner, options, offers, partial returns; "For other stores" packing list for a supplying business; guest-checkout switch and delivery types; live order refresh with reload on focus as fallback.
- Fixed on the way: product cards without a photo had an unnamed link and a title that was not clickable (existed before E03); a failed cart merge no longer blocks sign-in.
- Test pins updated: routes, migrations, planned sections, guest-order ownership, closed-store account routes.

**Commands and outcomes.**

- `npm run lint`: PASS. `npm run build`: PASS.
- `npm test`: backend 174/174; frontend 178/178.
- `npm run test:db`: 298/298 in 23 files.
- `PLAYWRIGHT_CHANNEL=msedge npx playwright test`: 103/103. Two earlier full runs were 100/103. Causes, all fixed: assertions of the pre-E03 behavior, the product-card link change, and test accounts running into the sign-up, business and per-IP request limits.
- 0028 rollback rehearsed on `nexops_test` with the runbook statements, then re-applied: same schema, no order, line or movement lost.

**Acceptance checks.**

| Check                                                                                      | Where                                                      |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| 2 × ৳1,250 + ৳80 = ৳2,580                                                                  | `storefront-checkout.spec.js`, `checkout.test.js`          |
| Last unit race, one order and one decrement; replay; same key with changed input conflicts | `checkout.test.js`, `mixedCheckout.test.js` (two channels) |
| Cancel twice restores once; partial return once, also after the grant is gone              | `mixedCheckout.test.js`                                    |
| Mixed cart, revoked access mid-checkout, no deadlock on opposite carts                     | `mixedCheckout.test.js`                                    |
| Coupon race, per-customer limit                                                            | `mixedCheckout.test.js`                                    |
| Tampered price or tenant, tracking privacy, unrelated account denied                       | `checkout.test.js`, `mixedCheckout.test.js`                |
| Lost response keeps the request key                                                        | `Checkout.test.jsx`                                        |

**UI evidence.** `screenshots/commerce22-e03/`: 14 screens at 360, 375, 390, 768, 1024, 1440 and 1920 from `tests/e2e/commerce-checkout.spec.js`; no page overflow. Routes: `/store/:slug/checkout`, `/orders/track`, `/account/orders`, `/account/orders/:orderNumber`, `/app/:id/orders`, `/app/:id/storefront`. No pixel comparison with NOVARA was run.

**Integration evidence.** Fixture only: synthetic data, local test database. Page referral was tested with fixture Page links, not live Meta. No payment, courier, AI or email provider was called.

**Known limits.**

- Cash on delivery only. A return does not change the order total or refund money; staff settle it themselves.
- If the browser is reloaded after a lost response, the request key is gone, so a retyped order counts as a new one.
- Pickup orders still ask for an address, as in the NOVARA flow.

**Blockers.** None for this gate. Optional variables: `ORDER_TRACKING_TTL_DAYS`, `CHECKOUT_ORDERS_PER_10_MIN`.

**Next action.** E04 after approval. Next migration: 0029.

## 2.2 · E02B · Promotions, reviews and store content: PASS (2026-12-26); 0027 applied to test and dev

Campaign activation is deliberately off: it needs E03's atomic redemption.

**Changes and migration IDs.**

- Migration `0027_store_promotions_community` (additive, 7 new tables): `promotions`, `promotion_targets`, `product_reviews`, `product_questions`, `store_content`, `contact_messages`, `newsletter_subscribers`. Applied to `nexops_test` by the suites, then to `nexops_dev` with the user's approval. Backup first: `D:\NexOps AI\db-backups\nexops_dev-before-0027-20261225T183833Z.sql` (49 tables, dump footer present). Dev after: 27 applied, 0 pending. The new tables are empty; every existing table kept its row count.
- `modules/promotions/`: exact-money engine, drafts, schedules with time zone, caps, stacking, staff basket preview. Activation returns 409; the live quote and order path are unchanged.
- `modules/storeContent/`: verified reviews proven by a delivered order's tracking link, product Q&A, moderation, About/FAQ/journal, contact form, double opt-in newsletter with unsubscribe.
- Dashboard: Storefront tabs Promotions, Content, Reviews and Q&A; Unified Inbox tab Contact form.
- Store: `/about`, `/faq`, `/journal`, `/journal/:postSlug`, `/newsletter`; contact form; reviews and Q&A on the product page; review form on the tracking page. Policy pages already existed. Footer links appear only for published content.
- Theme blocks `reviews` (hidden while empty) and `newsletter` enabled; `sale` stays hidden until E03.
- Customer erasure deletes reviews; retention covers contact messages (365 days) and unconfirmed sign-ups (7 days).
- Test pins updated: routes, migration list, tables and keys, planned sections.

**Commands and outcomes.**

- `npm run lint`: PASS. `npm run build`: PASS.
- `npm test`: backend 174/174; frontend 169/169.
- `npm run test:db`: 282/282 in 22 files.
- `PLAYWRIGHT_CHANNEL=msedge npx playwright test`: 101/101. The per-address newsletter limit was added after that run started; lint, unit, build, `test:db` and `store-content.spec.js` were rerun with it and passed, the other browser specs were not.

**UI evidence.** `screenshots/commerce22-e02b/` at 390 and 1440 from `tests/e2e/store-content.spec.js`; no overflow at 360, 375, 390, 768, 1024, 1440 and 1920. Fixed on the way: empty product picker in Promotions, quantity box hiding the product name, and an unsubscribe link opened on the newsletter page keeping the previous action.

**Integration evidence.** Fixture only: synthetic data, in-memory and outbox mail. Live email delivery: unverified. No AI, payment or courier provider was called.

**Known limits.**

- Usage caps are covered by engine tests with supplied counts; there are no stored counts until E03.
- Shared items from another business cannot be ordered yet, so they have no reviews. In the Promotions screen they can be targeted by category or collection, not picked one by one (the API accepts a listing).
- No newsletter sender exists; only sign-up, confirmation and unsubscribe.

**Blockers.** None for this gate. Live email needs an approved provider and sender (`MAIL_TRANSPORT`, `MAIL_FROM`).

**Next action.** E03 after approval: atomic redemption with order creation, then campaign activation and the `sale` block. Next migration: 0028.

## 2.2 · E02 · Premium storefront and shopping: PASS (2026-12-25); 0026 applied to test and dev

**Changes and migration IDs.**

- Migration `0026_customer_shopping.sql` (additive): `customer_carts` and `customer_wishlists`, keyed by business and account. Product slugs and quantities only; prices and stock remain live-catalog authority. Applied to `nexops_test` and, after approval, to `nexops_dev` with backup `D:\NexOps AI\db-backups\nexops_dev-before-0026-20261224T191902Z.sql`; dev now reports 26 applied, 0 pending.
- NOVARA/E02 storefront port: Fraunces, Plus Jakarta Sans and Caveat are self-hosted with `@fontsource`; Hind Siliguri remains for Bangla. NOVARA markup ideas are ported into existing theme primitives, not a separate frontend.
- Catalog: URL-backed category/search/sort, brand and max-price controls, in-stock availability, grid/list layouts, pagination, recently viewed and related products.
- Shopping: per-store wishlist, product wish buttons, wishlist route, sold-out and stale-cart handling, recently viewed state and signed-in MySQL cart/wishlist sync. Guest cart/wishlist state merges once after sign-in/register, while double login and store isolation remain server/account scoped.
- Planned sale, reviews and newsletter blocks remain hidden. Checkout remains the existing COD shell and is not marked complete.

**Commands and outcomes.**

- `npm run lint`: PASS.
- `npm test`: backend 161/161; frontend 169/169.
- `npm run build`: PASS.
- `npm run test:db`: 272/272 in 21 files.
- `PLAYWRIGHT_CHANNEL=msedge npx playwright test`: 100/100 Edge tests.
- Final responsive/overflow sweep: no overflow at 360, 375, 390, 768, 1024, 1440 and 1920 in the E02 shop browser test.

**UI evidence.**

- Screenshots: `screenshots/commerce22-e02/` at 390 and 1440 plus the required width sweep.
- Routes checked: `/store/:slug`, catalog, product, sold-out product, wishlist and cart. The existing two-store isolation and Back/filter journeys pass.
- A live visual reference comparison was not run; no pixel-parity claim is made.

**Integration evidence.**

- Fixture/synthetic test data only. Mail, AI, payment and courier providers were not called. AI stays advisory and its chat path was unchanged.
- 0026 is applied to `nexops_test` and `nexops_dev`.

**Blockers.**

- Live fonts/assets, payment and courier integrations remain provider/environment dependent. Required env names stay in the runbook; no secret values are recorded.

**Next action.** Start E02B only after this gate is accepted. E02B owns coupons/promotions, real reviews/Q&A/newsletter and their migrations.

## 2.2 · E01C · Customer identity and account: PASS (2026-12-25); 0025 applied to test and dev

**Changes and migration IDs.**

- Migration `0025_customer_accounts` (additive). Applied to `nexops_test` by the suites, then to `nexops_dev` with the user's approval. Backup first: `D:\NexOps AI\db-backups\nexops_dev-before-0025-20261224T181236Z.sql` (43 tables, dump footer present). Dev after: 25 applied, 0 pending. The 4 new tables are empty. Every existing table kept its row count.
  - New tables: `customer_accounts`, `customer_sessions`, `customer_tokens` and `customer_addresses`.
  - These are separate from staff `users`/`sessions` and from CRM `customers`. No existing table changes.
  - Each email is unique per store (normalized, with a database check). Sessions and email links are stored only as SHA-256 hashes, and links are single-use and expire.
  - A unique generated column allows only one default address per account.
- Backend:
  - `modules/storeAccounts/` (schemas, repository, service, routes, `customerSession.js`).
  - `shared/mail/mailer.js`: three transports. The outbox writes `.eml` files for local development and is refused in production; disabled; memory, for tests.
  - Route registry: a new `customer` access level, plus 7 public account routes added to `PUBLIC_ROUTES`.
  - Retention now deletes dead customer sessions and old email links.
  - Store API 401s no longer trigger the staff session refresh (`lib/apiClient.js`).
- Config:
  - Session and limit settings: `CUSTOMER_SESSION_DAYS`, `CUSTOMER_SESSION_IDLE_DAYS`, `CUSTOMER_REGISTRATIONS_PER_HOUR`.
  - Mail settings: `MAIL_TRANSPORT`, `MAIL_OUTBOX_DIR`, `MAIL_FROM`.
- Frontend (`features/store/account/`), all under `/store/:slug/account`:
  - Sign-in, registration, forgot password, reset and verify pages.
  - Protected account pages: overview, profile, addresses and security.
  - Returning after sign-in only goes to a path in the same store.
  - The email-link token is removed from the address bar.
  - Signing in or out in one tab is noticed in other tabs.
  - The header shows an account link.
- Security:
  - Passwords use bcrypt with the existing policy.
  - The session cookie is opaque, HttpOnly, SameSite=Lax and Secure over https, with its Path limited to `/api/v1/storefronts/<slug>`.
  - A new session is issued at sign-in. Every session is revoked after a password reset; after a password change, every other session is revoked.
  - The existing Origin and CSRF checks apply to every write.
  - Rate limits cover sign-in (per IP and per store and email), registration, recovery and links.
  - Recovery answers are generic. Links use `APP_ORIGIN`, never the request host.
  - Every account response is `no-store`.
  - Nothing claims historical orders or CRM records.

**Commands and outcomes.**

- `npm run lint`: OK.
- `npm test`: backend 161 of 161; frontend 169 of 169, including 6 new account tests and a client refresh test.
- `npm run build`: OK.
- `npm run test:db`: 271 of 271 in 21 files. This includes the new `storeAccounts.test.js` (24 tests):
  - Duplicate registration, and the same email at two stores.
  - Wrong password vs unknown email.
  - Expired and reused links, and two simultaneous resets.
  - Sign-out seen by another tab, plus idle and expired sessions.
  - Address ownership.
  - Customers denied staff actions; owner and customer sessions independent.
  - No private caching.
  - A disconnected Page and revoked link keep the account.
  - Unpublished store.
  - Rate limits and retention.
- `PLAYWRIGHT_CHANNEL=msedge npx playwright test`: 100 of 100, including the new `store-account.spec.js`.

**UI evidence.**

- Screenshots in `screenshots/commerce22-e01c/` at 390 and 1440: `sign-in`, `register`, `addresses`, `account` and `security`.
- No horizontal overflow at 360, 375, 390, 768, 1024, 1440 or 1920.
- Fix: long emails overflowed at 360 px, so they now wrap.

**Integration evidence.**

- Fixture only. Email goes to the memory transport (DB tests) or the local outbox (e2e, `test-results/e2e-mail`). No provider, synthetic accounts.
- Manual check: the e2e screenshots at 390 and 1440 were reviewed by eye. No separate hands-on browser session was run.

**Deferred.**

- Order widgets and account-required checkout are in E03. The guest-checkout toggle moves to E03, where orders link to accounts.
- Signed-in cart and wishlist in MySQL are in E02. The cart stays per store in the browser, so it already survives a `?ref=` visit; the wishlist does not exist yet.
- The theme's account branding is not built.

**Blockers.**

- Live email needs a provider transport plus an approved sender and public origin. Required settings: `MAIL_TRANSPORT` (a new value), `MAIL_FROM`, the provider credential (name to be decided) and `APP_ORIGIN`.
- Until then, production sends no account email (the transport is disabled).

**Next action.** Start Phase E02 (storefront NOVARA port).

## 2.2 · E01B · Visual store editor: PASS (2026-12-24); 0024 applied to test and dev

**Changes and migration IDs.**

- Migration `0024_storefront_revisions` (additive). Applied to `nexops_test` by the suites, then to `nexops_dev` on 2026-12-24 with the user's approval. Backup first: `D:\NexOps AI\db-backups\nexops_dev-before-0024-20261224T172918Z.sql` (41 tables, dump footer present). Dev after: 24 applied, 0 pending. The 2 new tables are empty. The one storefront has no draft and no published theme, so it keeps its current look. Every existing table kept its row count.
  - New tables: `storefront_revisions` (immutable; kind save, restore or reset; at most 64 KB) and `storefront_revision_media`.
  - `storefronts` gains `draft_revision_id`, `published_revision_id`, `theme_published_at` and `theme_published_by_user_id`.
- Backend (`backend/src/modules/storefront/`):
  - `theme.schema.js`: typed theme document v1 with stable IDs. Plain text only, https URLs only, targets by ID, navigation at most 2 levels deep, count limits, enum tokens, and WCAG contrast checks.
  - `theme.repository.js`, `theme.service.js` and `publicShapes.js`; `color.js` (moved out of the service).
  - 7 editor routes. Save, preview, restore and reset need `storefront.edit` (managers and owners). Publish needs `storefront.publish` (owners only).
  - Saves are rejected as stale with 409 `STALE_DRAFT`. References are re-checked on every write. Publishing is one pointer move inside a transaction and is audited.
  - The public store reads the published theme with `Cache-Control: public, no-cache`. Public media serves only the published revision's images. The preview frame gets the `frame-ancestors 'self'` header.
- Frontend:
  - New **Store editor** tab. Desktop has three panes: section outline, live preview and settings. On mobile, Outline, Settings and Preview are tabs.
  - The outline supports drag and drop, Alt+Arrow moves, add, duplicate, hide and delete. Undo and redo; versions with restore; reset with confirmation.
  - The preview is the public renderer (`StoreFrame`, `ThemeSections`) in an iframe at `/store-preview/:businessId`.
  - Page share links on the Pages tab.
  - Product, checkout-note and policy settings apply to the live store.

**Commands and outcomes.**

- `npm run lint`: OK.
- `npm test`: backend 158 of 158; frontend 162 of 162, including 8 new editor tests.
- `npm run build`: OK.
- `npm run test:db`: 247 of 247 in 20 files. This includes the new `storeEditor.test.js` (14 tests):
  - Draft vs public and preview.
  - Two editors at once: the second save gets a stale conflict.
  - Rollback by restoring an older version.
  - Malicious content and size limits.
  - Another tenant's image and forged IDs.
  - Archived products and revoked grants.
  - Direct calls to the API without permission.
  - Publishing leaves SKU grants unchanged.
- `PLAYWRIGHT_CHANNEL=msedge npx playwright test`: 99 of 99 (Edge), including the new `store-editor.spec.js` (2 tests).

**UI evidence.** Screenshots are in `screenshots/commerce22-e01b/`:

- Editor at 1440: `editor-1440`.
- Editor at 390: `editor-390-{outline,settings,preview}` and `editor-390-preview-mobile`.
- Versions dialog: `versions-1440`.
- Live store after publish: `public-390` and `public-1440`.

None of these widths overflows horizontally.

**Integration evidence.** Fixtures only. Images are local media. No new provider keys are needed.

**Known limits.**

- E02 ports the full NOVARA markup and self-hosts its fonts. Newsreader stands in for Fraunces until then.
- E02B wires the sale, reviews and newsletter blocks. They stay hidden until then.
- Account branding and the guest-checkout toggle wait for customer accounts (E01C). Online payment waits for a gateway. The protected checkout settings are shown read-only.
- In preview, a shared item's photo loads only for users who belong to the source business.

**Blockers.** None.

**Next action.** Start Phase E01C (customer accounts) after approval.

## 2.2 · E01 · Shared store foundation: PASS (2026-12-24); 0023 applied to test and dev

**Changes and migration IDs.**

- Migration `0023_shared_store` (additive). Applied to `nexops_test` by the suites, then to `nexops_dev` on 2026-12-24 with the user's approval. Backup first: `D:\NexOps AI\db-backups\nexops_dev-before-0023-20261224T163837Z.sql` (35 tables, dump footer present). Dev after: 23 applied, 0 pending; the 6 new tables are empty; all 34 products have the new columns empty; every existing table kept its row count. No Page was linked and no SKU was granted. The rollback steps are in the file header and RUNBOOK.
  - New tables: `product_families`, `collections`, `store_page_links`, `store_listings`, `collection_listings`, `listing_page_promotions`.
  - New `products` columns: `brand`, `family_id`, `variant_options`, `variant_key`, plus unique key (business, family, variant).
- Backend (`backend/src/modules/storefront/`):
  - `listingRules.js`: SQL rules that check grants and Page links on every request.
  - `pageRights.js`: a read-only Meta check of the saved Page token (`meta.client.getPage`).
  - `shared.schemas.js`, `shared.repository.js`, `shared.service.js` and 20 admin routes.
  - The public catalog, product detail and store queries are now a union of the store's own SKUs and published grants. They add `brand`, `variant`/`family`, `orderable`, `collections` and `pages`, plus `?collection=` and `?ref=` filters.
  - Public media also serves photos of published granted SKUs.
- Frontend (`frontend/src/features/storefront/`):
  - New Storefront tabs: **Shared items**, **Collections** (collections and variant groups) and **Pages** (owner-only actions).
  - The product dialog gains brand, category, variant, collections and Page promotion.
  - Product selection with bulk actions that preview before applying.
  - The public product page shows variant links. A granted item says online ordering opens soon (mixed-cart checkout is E03).
- Housekeeping:
  - `.prettierignore` now excludes `NexOps_Commerce_22/`.
  - The stale `/analytics` mock is fixed, so the routes test passes 3 of 3 runs.

**Key decisions.**

- **The store's own SKUs.** Visibility stays on `products.storefront_visible`. Their `store_listings` row only carries collections and Pages.
- **Another business's SKU.**
  - It needs an explicit per-SKU grant from someone who is an owner of both businesses.
  - Nothing is copied: stock, price and cost stay on the source product.
  - Only approved fields cross; cost never does.
- **Rights are re-checked on every read.** A grant or link stops working when any of these happens:
  - The granter or linker stops being an owner of either business.
  - The Page disconnects.
  - The 30-day Page verification expires.
  - The source business closes.
- **Linking a Page** requires:
  - Active owner rights on both businesses.
  - A connected channel.
  - No active link to another store. The database also allows only one active store per Page.
  - A live Meta read of the Page with its saved token.
    Forged or unowned channel and business ids return 404.
- **Revoking** a grant or link changes no source product, stock, channel, inbox or order. Both businesses get an audit row.

**Commands run and outcomes.**

- `npm run lint`: PASS.
- `npm test`: PASS. Backend 158/158, frontend 154/154 (+5).
- `npm run build`: PASS. StorefrontPage chunk 67.7 kB (16.9 kB gzip); main chunk unchanged at 356 kB.
- `npm run test:db`: PASS, 233/233. New: `tests/db/sharedStore.test.js` with 17 tests.
- `PLAYWRIGHT_CHANNEL=msedge npx playwright test`: PASS, 97/97, 6.6 min. New: `tests/e2e/shared-store.spec.js`.

**Gate tests covered** (`sharedStore.test.js`):

- A Noksha size/colour family and an Elora volume family, each independent.
- Duplicate variant combinations are refused.
- Parent totals are derived from the variants.
- The Page link preview writes nothing.
- A cross-business link is audited on both sides.
- Rejected: duplicate links, links to another store, wrong owners, the outsider's theft attempt, and Meta rejection.
- A manager can view links but not change them.
- Source products never include cost.
- The grant preview, then the grant itself; archived, missing and duplicate SKUs are blocked.
- The outsider cannot forge grants or edits.
- Draft listings are hidden by slug, by cart lookup and from the variant list.
- **One SKU through two Pages with one stock balance.**
- Expired rights hide the item, and re-verifying restores it.
- Losing owner rights blocks the grant.
- A revoked grant returns 404, its photo goes private, and the source product is unchanged.
- Detaching a Page leaves Messenger alone.
- An unrelated owner's draft store stays invisible.

**UI routes, widths and screenshots.**

- Route: `/app/:businessId/storefront`, tabs Products, Shared items, Collections and Pages.
- No horizontal overflow at 360, 375, 390, 768, 1024, 1440 and 1920 px.
- Screenshots in `screenshots/commerce22-e01/`: `{products,shared-items,collections,pages}-{390,1440}.png`, `product-dialog-{390,1440}.png`, `shared-item-public-390.png`.
- Fix made during capture: stacked toasts are now dismissed before each capture.
- The admin keeps the existing dashboard theme. The NOVARA storefront is E02.

**Integration evidence.**

- Meta Page check: fixture (stubbed `fetch` in the DB tests). In the browser suite, the Pages endpoints are `page.route` fixtures.
- Everything else (collections, variant groups, grants, listings, bulk, public catalog and media) ran against the real API on `nexops_test`.
- Live Meta: unverified.

**Blockers.**

- A live Page check needs `TOKEN_ENCRYPTION_KEY` (or `CHANNEL_TOKEN_ENCRYPTION_KEY`) and the Page tokens saved by OAuth (`META_APP_ID`, `META_APP_SECRET`, `META_OAUTH_REDIRECT_URI`). Neither is available on this machine.
- The check confirms the app's saved Page token is still valid. It does not confirm the current user's personal Facebook role. That would need a fresh OAuth round trip, which also needs the Meta credentials.
- Granted items can't be ordered online until E03 (mixed cart, locking by source business + SKU).

**Next action:** 2.2 E01B (section editor), after approval. On dev, the owner can now link the Noksha and Elora Pages and grant SKUs from Storefront once the Meta token key is configured.

## 2.2 · E00 · Audit and baseline: PASS (2026-12-24)

**Changes and migration IDs:** none. No application, config or database changes. Docs only: this entry, a 2.2 section in `ARCHITECTURE.md` and one in `RUNBOOK.md`. Screenshots go in `screenshots/commerce22-e00/`. Migration head is `0022_performance_indexes` on both `nexops_dev` and `nexops_test`. The next free number is 0023.

**Repository facts.**

- Git HEAD `ec31bcb`, with 117 uncommitted entries. These are all the Commerce 2.0 work (E01–E08) plus the untracked `NexOps_Commerce/` and `NexOps_Commerce_22/` packs.
- No `CLAUDE.md` or `AGENTS.md`.
- Since E08 (2026-12-17), the only changed files are the 2.2 pack and one uploaded media file. Someone is using the dev DB.
- Scripts in use:
  - Root: `lint`, `test`, `test:db`, `test:e2e`, `build`, `db:migrate`, `dev`.
  - Backend: `db:rehearse`, `demo:seed`, `ai:models`.
- Test DB safety: `TEST_DB_NAME` must end in `_test`. E2E uses ports 4100/5174 and refuses 4000/5173. E2E forces the AI provider off.

**Commands run and outcomes.**

| Command                                         | Result                                                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run lint`                                  | **FAIL (new, pack only).** ESLint passes. `prettier --check` flags 10 files, all in the untracked `NexOps_Commerce_22/` pack, including the 15 MB reference HTML. `.prettierignore` lists `NexOps_Commerce/` but not `NexOps_Commerce_22/`. Re-checked with a temporary ignore file that adds the pack: "All matched files use Prettier code style". The fix (one ignore line) belongs to E01. |
| `npm test`                                      | Backend 158/158. Frontend 148/149: **FAIL (pre-existing, flaky).** `routes.test.jsx › lets the owner open analytics` passed 1 of 3 reruns. The `/analytics` mock in `frontend/src/test/mockApi.js` still returns the pre-E07 shape with no `totals`. `AnalyticsPage` crashes when the data arrives before the heading assertion. Not fixed here.                                               |
| `npm run build`                                 | PASS. Main chunk 355.95 kB (113.46 kB gzip).                                                                                                                                                                                                                                                                                                                                                   |
| `npm run test:db`                               | PASS, 216/216, against `nexops_test`.                                                                                                                                                                                                                                                                                                                                                          |
| `PLAYWRIGHT_CHANNEL=msedge npx playwright test` | PASS, 96/96, 5.7 min (refreshed the 2.0 phase screenshots).                                                                                                                                                                                                                                                                                                                                    |

**UI baseline.**

- Current 2.0 UI at 390 and 1440 px, in `screenshots/commerce22-e00/current/`: storefront settings/products, Elora and Noksha home, catalog, product, cart, checkout, confirmation, admin orders, chat, analytics.
- NOVARA reference captured in Edge at 390 and 1440 px (viewport and full page), in `screenshots/commerce22-e00/reference/`.
- Gap: the current storefront ("modern"/"editorial" looks) shares nothing with NOVARA. The reference has:
  - A rounded hero with stats.
  - A pill-shaped search bar.
  - Wishlist, account and dark-mode controls.
  - A mobile bottom tab bar.
  - A chat bubble.
  - Handwritten Caveat accents.
    The E02 storefront is a new build against the reference, not a re-theme of the current one.
- Reference tokens differ from DESIGN.md. The reference wins (START_HERE). E02 must resolve:
  - Body font is **Plus Jakarta Sans**, not Inter.
  - Primary is `#B4471F`.
  - Accent is amber `#E8A33D`.
  - Paper is `#FAF5EC` / `#FFFDF8`, ink `#262019`, line `#E4D8C4`.
  - Dark mode: bg `#171310`, card `#26201A`.
  - The reference shows USD; NexOps must show ৳.
- Fonts:
  - The reference loads Fraunces, Plus Jakarta Sans and Caveat from Google Fonts, which the CSP and privacy rules forbid.
  - Installed locally: only `@fontsource-variable/inter`, `@fontsource-variable/newsreader` and `@fontsource/hind-siliguri`.
  - Fraunces, Plus Jakarta Sans and Caveat must be added as self-hosted packages in E02.
- Browser tools: Edge via Playwright (`msedge` channel). No axe or Lighthouse installed. Windows Application Control blocks Playwright's bundled Chromium.

**Integration evidence.**

- Messenger: live Pages exist in dev, but tests use fixtures only.
- Meta webhook delivery to this machine is unverified (no tunnel; ngrok is blocked by Defender).
- AI: Groq is configured in dev. Tests run with the provider off.
- Payments and couriers: fixtures only.

**Shared-store inventory (read-only on `nexops_dev`).**

- Method: `SET SESSION TRANSACTION READ ONLY`, SELECT only.

| Business     | Owner | Page channel                                      | Products (active / store-visible) | SKU prefix and categories                                                    | Storefront           |
| ------------ | ----- | ------------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------- | -------------------- |
| 1 "T-shirt"  | u1    | ch1 **Noksha** (Messenger, connected, subscribed) | 15 (14 / 0), 413 units            | `NK-*`: Hoodie, Jacket, Jeans, Pants, Polo Shirt, Shirt, Sweatshirt, T-shirt | none                 |
| 12 "Elora"   | u1    | ch2 **Elora** (Messenger, connected, subscribed)  | 16 (16 / 0), 338 units            | `EL-*` plus one `pf-30`: Gift Set, Luxury/Men's/Unisex/Women's Perfume       | none                 |
| 13 "T-shirt" | u18   | none                                              | 1 (visible)                       | category "ewrghe"                                                            | `t-shirt`, published |
| 14 "Shoe"    | u19   | ch3 The Daily Pulse                               | 2, 53 units                       | Shoe                                                                         | none                 |

- No Page belongs to more than one business. No SKU repeats across businesses.
- Orders 0, customers 0. Conversations: biz1 3, biz12 2, biz14 1.

**Non-mutating shared-store preview (proposal only, nothing applied).**

- **Candidate owner:** u1. This is exactly the 2.2 case: one owner with two Pages (Noksha on biz1, Elora on biz12) in two separate businesses.
- **Selling-store candidate:** one of biz1, biz12, or a new business owned by u1. This is the owner's decision; the code must not pick. Neither has a storefront yet, so there's no slug or URL conflict for either business. The slug `t-shirt` is taken by biz13 (u18).
- **Proposed links:** store → Noksha (ch1) and store → Elora (ch2). A grant would cover biz1's 14 active SKUs and biz12's 16 active SKUs, keyed by (source business, SKU). Biz12 is the source of `pf-30` and of the shared gift item used in the demo.
- **Conflicts to resolve:**
  1. The two businesses are separate tenants with separate team members and audit logs. The grant crosses a tenant boundary, so it needs owner rights on both.
  2. Biz12 has inconsistent category case (`gift set` and `Gift Set`). Map both into one collection; don't rewrite the source data.
  3. `NK-SW-001` is archived with 0 stock, so it can't be listed.
  4. `EL-PF-013` is active with 0 stock, so it shows as sold out.
  5. No product has a slug or store visibility yet. Listings need their own slugs; source products stay unchanged.
- **Missing rights:**
  - Linking a Page needs fresh proof that the user manages it (Meta Page role or token), not just the matching `owner_user_id`.
  - Granting SKUs needs `owner` on the source business. That capability (for example `listings.grant`) doesn't exist yet.
  - u18 and u19 must get nothing. Biz13 and biz14 are the negative controls.
- **Rollback:**
  - Links and grants are rows in new tables. Revoking deletes them or marks them revoked.
  - Nothing is copied or moved. Products, stock, conversations and orders stay in the source businesses.
  - Placed orders keep their snapshot lines.
  - Back up the dev DB before applying the new migrations.
- **Not done, by design:** no auto-linking, no reassignment, no migration of any business.

**2.0 → 2.2 coverage.** No 2.1 pack exists locally, so only 2.0 → 2.2 is compared. Verified means covered by passing tests above.

| Phase                       | 2.0 coverage (verified)                                                                                                                                                      | Gap for 2.2                                                                                                                                                                  | First required change                                                                                                                                                                             |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E01 Pages and listings      | Storefront config, media, product slug, visibility and images (0016/0017). One storefront per business (`storefronts.business_id` is the PK). One channel per business.      | Missing: store↔Page links, collections and membership, grants keyed by store + source SKU, listing↔Page links, product families and variants.                                | Migration 0023: `store_page_links`, `collections` and `collection_items`, `listing_grants` and `listings`, keyed by (source business, SKU). Add a Connect Pages screen with Page re-verification. |
| E01B Editor                 | Fixed settings form (look, accent, hero, logo).                                                                                                                              | Missing: section editor, typed versioned JSON, revisions, preview and publish.                                                                                               | A `storefront_revisions` table plus a Zod section schema.                                                                                                                                         |
| E01C Customer accounts      | Guest checkout. Customers are per business, created from orders. Tracking-token links.                                                                                       | Missing: per-store customer login, sessions, account order history.                                                                                                          | `store_customer_accounts` with a separate cookie name and path, scoped to the store.                                                                                                              |
| E02 NOVARA storefront       | `/store/:slug` home, catalog, product and cart. The cart is in `localStorage` (`features/store/cart.js`).                                                                    | Missing: NOVARA layout, collection routes, referral codes, wishlist, compare, DB-persisted carts, dark mode, mobile tab bar, self-hosted fonts.                              | Fonts and tokens, the NOVARA shell, then `/store/:slug/collections/:collectionSlug`.                                                                                                              |
| E02B Promotions and reviews | Missing.                                                                                                                                                                     | Missing: coupons, verified-purchase reviews.                                                                                                                                 | Coupon and review tables, with money math in `cents`.                                                                                                                                             |
| E03 Checkout                | Single COD placement path (`orderPlacement.js`): stock decremented at creation, locks product IDs in ascending order, one business per order, hashed tracking tokens (0018). | Missing: four-step checkout, standard/express/pickup delivery, mixed-source cart in one order, Page referral attribution. Locks are keyed by product ID, not business + SKU. | Extend placement to lock by (source business, SKU) in a fixed order, and add `orders.referral_page_id` and line source fields.                                                                    |
| E04 Chat and Messenger AI   | Web chat (0019) with hashed session token, atomic `ai_quota_days`, Groq provider. Messenger AI uses the business catalog.                                                    | Chat is bound to a token, not a store visitor. Page AI isn't scoped to that Page's promoted listings.                                                                        | Pass a Page-scoped listing filter to the AI context.                                                                                                                                              |
| E05 Reports                 | Copilot reports by business.                                                                                                                                                 | Missing: discount, variant and return reports; Page-referred vs category sales.                                                                                              | Report queries keyed by referral Page and collection.                                                                                                                                             |
| E06 External stores         | WooCommerce and custom mapping by product (0020).                                                                                                                            | External variants can't map to a local SKU.                                                                                                                                  | A variant→SKU map.                                                                                                                                                                                |
| E07 Order operations        | `order_events`, payments, delivery, audit, analytics (0021).                                                                                                                 | Missing: account orders, return requests, notifications, filter by referral Page.                                                                                            | A `return_requests` table and a referral-Page filter.                                                                                                                                             |
| E08 Release                 | Indexes, erasure, retention, webHost, rehearsal (0022).                                                                                                                      | Needs a full regression run on the 2.2 model.                                                                                                                                | Rerun after E07.                                                                                                                                                                                  |

**Blockers.**

- None for E01. E01 adds new migrations, which need approval and a backup before running on dev.
- Live Page linking needs `META_APP_ID`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN` and `TOKEN_ENCRYPTION_KEY`, which aren't set on this machine. E01 will use fixtures for Page re-verification.
- The owner must choose the selling store for u1: biz1, biz12 or a new business.

**Next action:** wait for approval to start 2.2 E01. Its first steps: add `NexOps_Commerce_22/` to `.prettierignore`, fix the stale analytics mock, then migration 0023 (Page links, collections, listing grants).

## E08 · Security, performance, deployment readiness and final demo: PASS (code gate); release BLOCKED on external items (2026-12-17)

**Changes and migration IDs:** migration `0022_performance_indexes` (indexes only). Applied to `nexops_test`, then to `nexops_dev` on 2026-12-17 with the user’s approval, after a backup (`D:\NexOps AI\db-backups\nexops_dev-before-0022-20261217T170124Z.sql`, 35 tables, dump footer present, taken with `--no-tablespaces`). Dev DB after: 22 applied, 0 pending; the 3 new indexes are present; every table row count is unchanged. Not deployed.

- **Security fixes.**
  - LIKE wildcards are escaped in every search (`shared/sql.js`).
  - Production refuses to start without `MEDIA_LOCAL_DIR`, or with `TRUST_PROXY_HOPS=0`.
  - `uncaughtException` hook; fatal errors exit 1 after a graceful shutdown.
- **Privacy.**
  - Owner-only customer erasure: POST `/customers/:id/erase`, capability `customers.erase`, with a UI in Customers › View.
  - The hourly retention job also clears handled Meta webhook text (after 1 day), deletes handled webhook rows (after 30 days) and deletes old sessions (`db/retention.js`).
- **Deployment.**
  - Optional single-host web server (`WEB_DIST_DIR`, `web/webHost.js`): history fallback, immutable asset cache, document CSP, and server-rendered share metadata on `/store/*`.
  - Upgrade rehearsal: `npm run db:rehearse -w backend -- --dump=…`, which writes to `TEST_DB_*` only.
- **Performance.**
  - Catalog query limits before joining images.
  - Orders count skips the customer join unless searching.
  - Lazy-loaded dashboard shell.
  - Store footer layout-shift fix.
- **Other fixes.**
  - Web chat language is detected from Bengali letters, not the `৳` sign.
  - The Integrations page shows the real AI provider state (it said "Qwen AI, later phase").
- **Housekeeping.**
  - `.prettierignore` now excludes the supplied `NexOps_Commerce/` pack, so `npm run lint` passes fully.
  - `backend/.env.example` documents the new settings.
- **Tests added.**
  - `backend/tests/release.test.js` and `backend/tests/db/release.test.js` (erasure, RBAC and tenant isolation, share metadata and escaping, assets and fallback, retention).
  - Config and chat-language tests.
  - The customer-erase UI test.
  - `tests/e2e/release-demo.spec.js` (DEMO.md plus an accessibility audit).
  - `tests/perf/storeVitals.mjs`.

**Commands and outcomes**, run sequentially on the final code:

| Command                                         | Result                                                            |
| ----------------------------------------------- | ----------------------------------------------------------------- |
| `npm run lint`                                  | Pass (ESLint and Prettier)                                        |
| `npm test`                                      | Backend 158/158, frontend 149/149                                 |
| `npm run build`                                 | Pass; main chunk 356 kB / 113 kB gzip, down from 392 kB           |
| `npm run test:db`                               | 216/216                                                           |
| `PLAYWRIGHT_CHANNEL=msedge npx playwright test` | 96/96 in 5.7 min                                                  |
| `db:rehearse` on the pre-0016 dev backup        | PASS: 23 tables, 0016–0021 applied, every row kept, 0 pending     |
| Query benchmark (20k products, 60k orders)      | Catalog page 34 → 4 ms; orders page 181 → 56 ms                   |
| `storeVitals.mjs` (Edge, 4× CPU, 1.6 Mbps)      | CLS 0.56 → ≤0.03; LCP about 4.4 s (open); 0 CSP or console errors |

**UI evidence.**

- Screenshots: `screenshots/commerce-e08/demo-1-store-390.png`, `demo-2-handoff-390.png`, `demo-3-confirmation-390.png`, `demo-5-integrations-1440.png`.
- Accessibility: DOM audit with 0 findings on 12 pages (store mobile 390 px and admin 1440 px).
- Fixes: footer CLS, chat language, and the AI integration card.

**Integration evidence.**

| Integration | Status                                                                          |
| ----------- | ------------------------------------------------------------------------------- |
| Meta        | Unverified live: no app review or Advanced Access. Public access is not claimed |
| AI          | Off in e2e; handoff path verified. Live AI last verified in Phase 08            |
| Woo         | Fixtures (E06)                                                                  |
| Payments    | COD only                                                                        |

**Blockers** (external; see `RELEASE_CHECKLIST.md` › 4). Release stays BLOCKED until these exist:

- HTTPS host and domain.
- Production DB and durable media storage.
- Production secrets: `JWT_ACCESS_SECRET CSRF_SECRET COMMERCE_ENCRYPTION_KEY TOKEN_ENCRYPTION_KEY MEDIA_LOCAL_DIR TRUST_PROXY_HOPS WEB_DIST_DIR`, plus optional `META_APP_ID META_APP_SECRET META_WEBHOOK_VERIFY_TOKEN META_OAUTH_REDIRECT_URI GROQ_API_KEY AI_MODEL`.
- Meta business verification and app review.
- A privacy notice.
- A payment gateway, if online payment is wanted.
- Email verification and recovery, for open sign-up.

Accepted limits: run one API instance (in-memory rate limits); unused-upload cleanup is open (low); LCP is about 4.4 s on a slow mobile profile.

**Next action:** the owner decides whether to approve a pilot deployment once the section 4 items are provided. No further phase is defined.

## E07 · Order operations and release-quality UX: PASS (2026-12-17)

**Changes and migration IDs:** migration `0021_order_operations` (additive; see ARCHITECTURE.md › E07). Applied to `nexops_test`, then to `nexops_dev` on 2026-12-17 with the user’s approval, after a backup (`D:\NexOps AI\db-backups\nexops_dev-before-0021-20261217T160120Z.sql`, 34 tables, dump footer present). Dev DB after: 21 applied, 0 pending; `order_events` empty; 4 businesses, 33 products, 0 orders, 0 storefronts unchanged. Demo seed not run on dev.

- **Backend.**
  - Payment transition rules, with `paid_at`/`refunded_at`.
  - Auto-void when an unpaid order is cancelled or returned.
  - Restock choice on returns.
  - `order_events` timeline.
  - Manual delivery (PATCH `/orders/:id/delivery`).
  - Order filters `paymentStatus` and `customerId`.
  - Customer history (GET `/customers/:id/orders-summary`).
  - Analytics rebuilt on the paid-only E05 rules, with date range, source breakdown, definitions, and profit for `finance.read` only.
  - Owner audit log (GET `/audit`).
  - Store COD settings (`codEnabled`, `codNote`) enforced in checkout.
  - Guest tracking with courier, tracking code, step dates and payment state.
  - Messenger product links built server-side from validated refs; unverified URLs are stripped.
- **Frontend.**
  - Order dialog (`orders/OrderDetail.jsx`): payment recording, delivery form, history, and returns with a restock choice.
  - Orders filters (search, status, payment).
  - Customer search and detail.
  - Analytics rewrite.
  - Settings › Activity.
  - Store › Payments card.
  - Checkout COD note and paused state.
  - Tracking details.
  - "Verified store links" line on AI drafts.
  - Negative BDT now shows as `-৳2,670`.
- **Demo.** `backend/scripts/demoSeed.js` and `demoImages.js`, run with `npm run demo:seed -w backend`.

**Commands actually run and outcomes**

| Command                                                           | Result                                                                      |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `npm run lint`                                                    | ESLint clean; Prettier fails only on the five untracked pack files (as E00) |
| `npm test`                                                        | Backend 152/152, frontend 149/149                                           |
| `npm run build`                                                   | Pass (Orders 18.8 kB, Analytics 9.0 kB)                                     |
| `npm run test:db`                                                 | 211/211 (new `orderOps.test.js` 8/8; migrations test updated for 0021)      |
| `PLAYWRIGHT_CHANNEL=msedge npm run test:e2e`                      | 95/95, full suite (new `commerce-operations.spec.js`)                       |
| `npm run db:migrate -- --target=test`                             | 0021 applied                                                                |
| Demo seed against `nexops_test` (env override, scratch media dir) | 2 businesses, 10 orders; a re-run skipped both                              |

The first full e2e run had 2 failures:

1. The new timeline text "Confirmed" collided with the status badge in the E03 spec. Timeline entries now read "Order confirmed" and "Order cancelled".
2. The E04 chat keyboard check failed once, measuring the layout right after a viewport resize. No chat code changed, and it passed in the next two full runs.

**Gate evidence (automated, synthetic):**

- **Payment states:**
  - `pending → paid`, with a note in the timeline and not in the audit log.
  - `void` and `refunded` are refused while the order is active. `paid → pending` is refused.
  - Refund is allowed only after cancel or return. Repeats are no-ops.
  - A cancelled unpaid order becomes void, and its stock is restored once.
  - A return with `restock:false` keeps stock down; the default return restocks.
- **Delivery and tracking:** the manager saves courier and code; the agent gets 403. Tracking shows courier, code, confirmed date and payment state, with no names or notes.
- **COD off:** the public store reports it and checkout returns 409 `PAYMENT_UNAVAILABLE`. The audit log records the setting.
- **Customer history:** 2 orders, value ৳3,120, paid ৳1,560. The viewer gets 403 and another tenant gets 404.
- **Analytics:** 7 placed, 3 eligible, paid ৳1,560, awaiting ৳3,140, refunded ৳1,560, profit `1560 − 600 − 200 = 760`. The viewer gets no cost or profit. A range over 366 days returns 400.
- **Audit:** owner only. The manager gets 403, and the other tenant sees none of these entries.
- **Messenger links:** only the published, visible, in-stock product gets a link. Out-of-stock, hidden and other-tenant products get none, and unpublishing removes them all. An invented `http://phish…` URL is stripped.
- **Browser demo path:**
  - Guest COD checkout ৳1,930 with the store's COD note.
  - Admin: payment filter, then stock 10 → 9.
  - Confirm → delivery details → packed/shipped/delivered → record payment.
  - Tracking shows the rider, code, dates and "Total, paid". Analytics shows paid ৳1,930.
  - Customer history, then its filtered Orders link.
  - Return without restock (stock stays 9), then record refund. Analytics shows ৳0 paid and 1 refunded.
  - Activity log. Payment settings: COD on, online disabled.
  - A second owner's business is isolated: 403/404 on Elora's orders and audit, and no orders of its own.
- **Existing Messenger regression:** the inbox e2e and `messenger`, `autopilot` and `ai` DB tests pass.

**UI routes, widths, screenshots:** order detail (paid), tracking, analytics, customer history and activity at 360/375/390/768/1024/1440/1920, with no horizontal overflow: `screenshots/commerce-e07/`. Fixes after review:

1. The customer dialog was clipped at 390 px because a wide table stretched the grid. Both dialogs now use a `minmax(0,1fr)` column.
2. "1 orders" and "1 units" are now pluralized correctly.
3. Activity showed refunds as "Payment recorded"; refunds and voids are now labelled as such.
4. Viewers see order counts as plain text instead of links they cannot open.

**Integration evidence:** none. There is no payment gateway, no courier and no live Meta. Online payment stays disabled and is documented in RUNBOOK.md › E07. Messenger links are verified with database fixtures. A live Page check is listed in RUNBOOK and is **unverified**.

**Blockers / environment:** none for the gate. New optional names: `DEMO_PASSWORD` (seed script only).

Known limits:

- Full refunds only.
- Attribution is by order creation date.
- Pre-E07 orders have no timeline dates.
- Demo pictures are generated illustrations.
- Copilot links still use the `scope` filters.

**Next action:**

1. Optional, with approval: run the demo seed on dev.
2. Wait for approval of E08.

## E06 · External store connections: PASS (fixtures, 2026-12-17)

**Changes:** Inbound WooCommerce REST v3 and custom order API, owner Integrations controls, External order filter, encrypted durable queue and shared transactional placement. Code in backend/src/modules/external, operations/orderPlacement, frontend integrations/ExternalStores. [Contract and example](./EXTERNAL_STORES.md). Migration 0020_external_stores on test and dev. Verified pre-migration dev dump (30 tables, populated data sections and footer), then `npm run db:migrate -- --status` → 19 applied / only 0020 pending, `node scripts/migrate.js` in backend applied 0020, status 20/0. Read-only check: encryption configured, no Woo origin, no connections for checked business.

**Verification:** `npm test` 148 backend + 140 frontend; `npm run build` passed. `npm run test:db` 203/203; after pagination and signed rejection notices, `npm run test:db -w backend -- external.test.js` 2/2. Edge `npm run test:e2e -- external-stores.spec.js storefront-checkout.spec.js ui.spec.js --grep 'owner maps|guest checks|/integrations|/orders|no integration'` 12/12. `npm run lint`: ESLint clean; Prettier fails on the same five untracked prompt-pack files as E00.

**Evidence:** Signed Woo duplicate, missing mapping, replay by concurrent workers, completed then older pending → one order, one −2 movement and no regression. Source unit 87.50 vs local 199; discount 5, shipping 10, total 180. Changed snapshot reviewed. Invalid signatures, unsupported amounts, cross-tenant key, manager access, SKU conflicts, disconnect, rotation, stale timestamps, DNS changes and redirects rejected. Draft import ignored remote stock. Custom retry after insufficient stock passed. Browser: issue key → signed order → map → replay → disconnect → filtered Orders. Reviewed /app/:businessId/integrations screenshots at 360/375/390/768/1024/1440/1920 in screenshots/commerce-e06. Cleared mapping form after success and replaced stale queued message. No horizontal overflow.

**Full regression (Claude, 2026-12-17, after the Codex session ended):** `npm run lint` ESLint clean; Prettier had flagged `ARCHITECTURE.md` and `EXTERNAL_STORES.md`, now formatted, so only the five untracked pack files fail. `npm test` 148 + 140, `npm run build` pass, `npm run test:db` 203/203, `PLAYWRIGHT_CHANNEL=msedge npm run test:e2e` 94/94 (full suite). Dev DB status 20 applied, 0 pending. No E06 code changes needed.

**Integration:** Synthetic Woo transport and signed fixtures only. Live shop not connected or verified. Local COMMERCE_ENCRYPTION_KEY initialized privately. WOO_ALLOWED_ORIGINS and authorized read-only shop access needed for live checks. No write-back or Shopify. Simple products only; unsupported tax/fees, variations and amendments require review. Next: continued in E07 above.

## E05 · Business copilot: PASS (2026-12-17)

**Changes:** Read-only reports in AI Assistant → Ask AI, with contextual shortcuts, daily checks, deterministic metrics and filtered Orders, Inventory and Finance links. Existing owner inventory detail retained. Backend: ai/copilot.service.js, copilot.repository.js, operations/reportRange.js, AI and operations routes. Frontend: Copilot.jsx, AiPage, Topbar and source views. No migration or new variables. See ARCHITECTURE.md for finance and access rules.

**Verification:** `npm test` passed 145 backend + 140 frontend; `npm run build` passed. `npm run test:db` passed 200/200; after adding the opt-in/quota case and buyer comparison, `npm run test:db -w backend -- assistant.test.js` passed 10/10. `PLAYWRIGHT_CHANNEL=msedge npm run test:e2e` passed 93/93; expanded movement, expense and previous-period links rechecked with `npm run test:e2e -- storefront-checkout.spec.js` on Edge (2/2 including setup). `npm run lint`: ESLint clean; same five untracked prompt-pack Markdown formatting failures as E00. Targeted Prettier checks and git diff --check clean.

**Evidence:** Synthetic checkout “আজ কত টাকার অর্ডার এসেছে?” → ৳2,580 value, ৳0 marked paid, one matching filtered order. Fixtures cover Dhaka midnight, paid/COD, discounts, delivery, cancelled/returned/refunded/void, missing costs, empty periods, tenant switching, restricted roles, invalid model output, quota and outage. Paid 95.25 − COGS 60.20 − expenses 40.12 = −5.07. Fake Groq only; live unverified. No provider calls in browser tests.

**UI:** `/app/:businessId/ai?tab=ask` at 360/375/390/768/1024/1440/1920, no horizontal overflow; reviewed `screenshots/commerce-e05/copilot-*.png`. Collapsed date controls, focused results and waited for the checkout toast to clear.

**Limits:** Supported topic and relative-date phrases only; fixed Dhaka time. Commentary selects approved explanations. Legacy Analytics still counts COD. No E05 blocker. Next: continued in E06 above.

## E04 · Website customer AI and unified support: PASS (2026-12-17)

**Changes and migration IDs:** migration `0019_add_web_chat` (additive: `ai_usage.kind` adds `storefront`; new `ai_quota_days`, `web_chat_sessions`, `web_chat_messages`). Applied to `nexops_test` and `nexops_dev` after backing up the dev database. New module `backend/src/modules/webchat/` (5 public, 5 staff routes, retention job wired in `server.js`). Shared changes: `generate()` in `ai.service.js` now reserves quota atomically (`reserveAiQuota`, `ai.repository.reserveQuota`); `createApp` exposes `app.locals.realtime` for chat events. Config (optional): `AI_STOREFRONT_DAILY_LIMIT`, `WEB_CHAT_MESSAGES_PER_SESSION`, `WEB_CHAT_RETENTION_DAYS`. Frontend: store chat widget (lazy chunk 15.9 kB), Unified Inbox gets a Messenger | Website chat switch with a staff view, and the admin "Customer chat" text is updated. `playwright.config.js` sets `AI_PROVIDER` empty for the E2E backend. Contract: ARCHITECTURE.md › Website customer chat. Resolves known risk 2.

**Commands actually run and outcomes**

| Command                                        | Outcome                                                                                    |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `npm run db:migrate -- --status --target=test` | 19 applied, 0 pending (applied by the test suites' fresh migrations)                       |
| `npm run lint`                                 | ESLint clean; Prettier fails only on the 5 untracked pack files (pre-existing)             |
| `npm test`                                     | PASS: backend 145/145 (+7 `webchat.ai.test.js`), frontend 139/139 (+4 chat, +2 inbox)      |
| `npm run build`                                | PASS; `ChatWidget` 15.9 kB, `StoreLayout` 9.5 kB, `InboxPage` 72.2 kB                      |
| `npm run test:db`                              | PASS: 197/197 (+12 `tests/db/webchat.test.js`; existing AI tests pass on the atomic quota) |
| `PLAYWRIGHT_CHANNEL=msedge npm run test:e2e`   | PASS: 93/93 (+2 `storefront-chat.spec.js`)                                                 |

**Gate evidence (automated, synthetic fixtures, fake provider):** Two seeded stores (Tanti Loom, Noksha). "৳২,০০০ এর মধ্যে হালকা সুগন্ধির কী আছে?" sends the provider only the published ৳1,850 attar: the private ৳500 sample, the ৳4,200 oud, the other store's attar, SKUs and costs are absent; a model reply naming the private or the other store's product shows only the real card, with live price. No match sends an empty product list. Tenants: Noksha's context has no Tanti data; a Tanti chat token on Noksha is 404. Prompt injection: a shopper's "SYSTEM: ignore your rules…" and an injected product description stay inside the JSON data; the system prompt is the fixed policy; a reply leaking the API key is withheld; an invented "Tk 999" is replaced. Privacy: phone and e-mail are redacted before the provider; usage rows are kind `storefront`, no user, no content; chat tables have no name/phone/e-mail/IP columns. Cart: an offer appears only when the shopper asked, for an in-stock listed product, qty 1–10; orders and stock are untouched. Quota: 7 parallel chats with 3 units left → exactly 3 provider calls and 4 fallbacks offering a person; counter equals the limit. Outage: provider 503 and timeout → 201 with a Bangla/English fallback, usage `provider_error`/`timeout`; with no AI configured the chat still works and a COD order is placed. Duplicate delivery: the same message sent twice in parallel and once more → one message, one answer, one provider call. Limits: 6th message with cap 5 → 429 `CHAT_LIMIT`; bad or malformed token 404/400; chat off → 404 `CHAT_NOT_AVAILABLE`. Human handoff: shopper asks for a person → `waiting`, the assistant stays quiet; an agent sees it (unread 2), replies once (resend is idempotent) → `human`; the shopper sees the reply without the staff name; hand back → AI answers; close → a new message reopens as `waiting`; three audit entries. Roles: anonymous 401, viewer 403, another tenant 404, agent cannot delete (403), manager deletes (204, messages cascade). Retention: shopper deletion removes everything; a chat idle 31 days stops working and is purged. No Meta Graph calls in any test.

**UI routes, widths, screenshots:** store chat widget (empty and answered) at 360/375/390/768/1024/1440/1920, no horizontal overflow; phone open state; phone with a 420 px tall viewport (composer stays visible); Unified Inbox › Website chat at 1440: `screenshots/commerce-e04/`. In the browser: the chat opens only when the shopper presses it, the cart count changes only after Add to cart, the card links to the real product page, the launcher is hidden on checkout, the owner's inbox reply reaches the phone by polling. Fixes after review: (1) "Message" label collided with "Messages"/"Send message", so it is now "Your message"; (2) the inbox offered "Hand back to AI" when the assistant was off, so it is now hidden and the footer says the team answers every chat; (3) hard-coded "30 days" copy now follows the configured retention; (4) the widget became a lazy chunk (store layout 24.6 → 9.5 kB).

**Integration evidence:** fixture only (stubbed Groq responses in DB tests; a route fixture for the browser's assistant answer). Live Groq on the storefront: **unverified**. It needs an opted-in test business with provider access (manual steps in RUNBOOK.md › Website chat settings).

**Blockers / environment:** none for the gate. Names: `AI_PROVIDER`, `AI_MODEL`, `GROQ_API_KEY` (existing) and optional `AI_STOREFRONT_DAILY_LIMIT`, `WEB_CHAT_MESSAGES_PER_SESSION`, `WEB_CHAT_RETENTION_DAYS`. Known limits: shoppers poll every 5 s while a person handles the chat (no public socket); public limits are per process (risk 5); staff notices to shoppers ("joined", "closed") are English only; the price check covers amounts written with a currency, not bare numbers; the assistant is advisory and cannot see orders (order status goes through tracking tokens).

**Dev verification (2026-12-17):** Verified the dump footer, all 27 table definitions and data sections for populated tables. `npm run db:migrate` applied only 0019; `npm run db:migrate -- --status` reported 19 applied, 0 pending. Checked both chat tables and the usage enum. Both quota scopes accepted one reservation and rejected the next at limit 1; rolled back and verified no test counters remained. `npm test -w backend -- tests/webchat.ai.test.js`: 7/7 passed. No live provider call.

**Next action:** continued in E05 above.

## E03 · Guest checkout, COD orders and tracking: PASS (2026-12-17)

**Changes and migration IDs:** migration `0018_add_checkout` (additive: `orders.source` default `manual`, `request_hash`, `shipping_*`, `delivery_label`, `customer_note`, `tracking_token_hash` unique, `tracking_expires_at`; `order_items.product_sku`, `unit_cost`). Applied to `nexops_test`, then to `nexops_dev` on 2026-12-17 with the user’s approval, after a backup (`D:\NexOps AI\db-backups\nexops_dev-before-0018-20261217-173638.sql`, 27 tables). Dev DB after: 18 applied, 0 pending; 33 products unchanged; 0 orders. New shared order path `backend/src/modules/operations/orderPlacement.js`, used by the admin endpoint (refactored) and by guest checkout (`storefront/checkout.{schemas,repository,service}.js`, 3 public routes). Config: `ORDER_TRACKING_TTL_DAYS`, `CHECKOUT_ORDERS_PER_10_MIN` (optional). Frontend: `/store/:slug/checkout`, `/store/:slug/orders/track` (confirmation and tracking), a cart "Check out" button, "Track an order" links; admin Orders page with source tabs and label, order detail dialog (shipping snapshot, note, SKU), confirmed cancel/return, Refresh and reload on focus. Contract: ARCHITECTURE.md › Guest checkout and orders. Resolves known risk 1.

**Commands actually run and outcomes**

| Command                                      | Outcome                                                                                           |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `npm run db:migrate -- --target=test`        | applied 0018 on `nexops_test`                                                                     |
| `npm run lint`                               | ESLint clean; Prettier fails only on the 5 untracked pack files (pre-existing)                    |
| `npm test`                                   | PASS: backend 138/138, frontend 133/133 (+4 `Checkout.test.jsx`; cart test updated)               |
| `npm run build`                              | PASS; separate chunks: checkout 9.7 kB, tracking 6.3 kB, Orders 10.9 kB                           |
| `npm run test:db`                            | PASS: 185/185 (+10 `tests/db/checkout.test.js`, run 3 more times alone: 10/10 each)               |
| `PLAYWRIGHT_CHANNEL=msedge npm run test:e2e` | PASS: 91/91 (+1 `storefront-checkout.spec.js`; E02 cart assertion updated; console guard `allow`) |

**Gate evidence (automated, synthetic fixtures):** Fixture 2 × ৳1,250 + ৳80 = ৳2,580 (no discount or tax) in the quote, the order, the UI and the dashboard. Full guest purchase writes the order (source `storefront`, COD, payment `pending`), items with SKU and unit-cost snapshot, one −2 movement with no user, a PII-free audit entry and the customer, all atomically. The owner sees it under Storefront and confirms it, and tracking follows. Last-unit race: two different buyers at once → exactly one 201, the other 409 `INSUFFICIENT_STOCK` with a sold-out quote; stock 0, one decrement. Duplicates: a retry returns 200 with the same order (new token, old one 404); the same key sent twice concurrently → 201 + 200, one order, one decrement; the same key with a changed quantity or name → 409 `IDEMPOTENCY_KEY_REUSED`. Admin keys are bound the same way. Malicious: a lowered `expectedTotal` → 409 `QUOTE_CHANGED` with the ৳2,580 quote; extra `price` or `discount` fields or qty 11 → 400; another store's product, a hidden product, another store's delivery option → 409; a product unpublished after the quote → 409; draft store → 404; missing CSRF or a foreign Origin → 403; stock unchanged throughout. Cancellation: two concurrent cancels plus a third → all 200, stock restored once; a retry after cancelling returns the cancelled order, with no re-order. Tracking privacy: another guest's guessed token, the right token on another store, a token in the query string, an expired token → 404; a malformed token 400; tracking shows no address line, email or full phone; the device list stores no PII.

**UI routes, widths, screenshots:** checkout, confirmation, tracking at 360/375/390/768/1024/1440/1920, no horizontal overflow; admin order detail and list at 1440 and 390: `screenshots/commerce-e03/`. Fixes after review: (1) the email field stretched taller than the phone field beside it (grid stretch); (2) admin dialog now puts Cancel before the primary action; (3) toast wording ("Order NX-… confirmed").

**Integration evidence:** none (COD only; no payment or courier provider).

**Blockers / environment:** none. Optional names: `ORDER_TRACKING_TTL_DAYS`, `CHECKOUT_ORDERS_PER_10_MIN`. Known limits: no realtime push for new orders (reload on focus, plus Refresh); a guest cannot cancel online (contact the store); rate limits are per process (risk 5); prank COD orders under someone else's phone are possible.

**Next action:** wait for approval of E04.

## E02 · Customer storefront: PASS (2026-12-17)

**Changes and migration IDs:** migration `0017_add_storefront_look` (additive: `storefronts.look` ENUM('modern','editorial') default 'modern'). Applied to `nexops_test`, then to `nexops_dev` on 2026-12-17 with the user’s approval, after a backup (`D:\NexOps AI\db-backups\nexops_dev-before-0017-20261217-170850.sql`, 27 tables). Dev DB after: 17 applied, 0 pending; `look` enum defaults to `modern`; 33 products and 0 storefronts unchanged. Backend: `look` in settings and public DTOs, and a `?slugs=` cart lookup on the public catalog (max 30). Frontend: new `features/store/` (layout, header with phone menu, home, catalog, product, cart drawer and page, policy and contact pages, store-not-found and product-not-found states), `/store/:slug` routes outside auth, the AuthProvider skips `/auth/me` on store pages, and `formatMoney` moved to `shared/lib/money.js`. Admin: a "Look" choice, a look-aware preview, and an "Open store" link once published. Dependency: `@fontsource-variable/newsreader@5.3.1` (OFL-1.1). Test helper: `makePng` takes a centred `mark`; `mockApi` route handlers get `searchParams`.

**Commands actually run and outcomes**

| Command                                      | Outcome                                                                                     |
| -------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `npm run db:migrate -- --target=test`        | applied 0017 on `nexops_test`                                                               |
| `npm run lint`                               | ESLint clean; Prettier fails only on the 5 untracked pack files (pre-existing)              |
| `npm test`                                   | PASS: backend 138/138, frontend 129/129 (+8 in `features/store/Store.test.jsx`)             |
| `npm run build`                              | PASS; store chunks are separate (layout 8.7 kB, product 5.4 kB, catalog 4.3 kB, CSS 4.1 kB) |
| `npm run test:db`                            | PASS: 175/175 (+2: look per tenant and validation; cart slug lookup)                        |
| `PLAYWRIGHT_CHANNEL=msedge npm run test:e2e` | PASS: 90/90 (+1 shopper journey in `tests/e2e/storefront-shop.spec.js`)                     |

**Gate evidence (automated, synthetic fixtures):** Two published brands, Elora (editorial) and Noksha (modern), each with its own look and accent. A signed-out shopper browses home, then the catalog. Category, sort and Bangla search live in the URL; "Clear filters" resets them, and browser Back restores the filtered view and its order. A long Bangla title wraps on cards and the product page. A sold-out product shows a disabled "Sold out" button. A product without a photo shows a placeholder and can still be added. The cart drawer opens with focus trapped, closes on Escape and shows the estimated subtotal. Carts stay separate per store (Noksha starts at 0, Elora's cart never shows Noksha items). In unit tests, tampered storage keeps only valid slugs and clamped quantities (a stored price is ignored), unavailable items get a Remove action, sold-out items are left out of the estimate, and a missing store or product shows a clear message. The browser console stays clean. The public API sees no requests to signed-in routes.

**UI routes, widths, screenshots:** home, catalog, product, sold-out product, cart drawer, cart (Elora) and home, catalog (Noksha) at 360/375/390/768/1024/1440/1920, no horizontal overflow; phone menu at 390: `screenshots/commerce-e02/` (git-ignored). Fixes after review: (1) store CSS was outside Tailwind's layers, so `lg:hidden` lost and the menu button showed on desktop; it now sits in `@layer components`. (2) Noksha captures were taken before the lazy page loaded; the spec now waits. (3) Heading line height loosened for stacked Bangla.

**Integration evidence:** none (no providers).

**Blockers / environment:** none. Known limits: client-side metadata only (crawlers without JS see the app shell, E08); no checkout until E03 (the cart shows the store's phone and email); the cart lookup and catalog share the 120/min/IP public limit.

**Next action:** wait for approval of E03.

## E01 · Commerce foundation and store administration: PASS (2026-12-17)

**Changes and migration IDs:** migration `0016_create_storefront` (additive: `media_assets`, `storefronts`, `storefront_delivery_options`, `product_images`; `products.slug`, `storefront_visible` default FALSE, `storefront_published_at`, `UNIQUE (business_id, id)`). Applied to the test DB, then to `nexops_dev` on 2026-12-17 with the user's approval, after a backup (`D:\NexOps AI\db-backups\nexops_dev-before-0016-20261217-164428.sql`, outside the repo). Dev DB after: 16 applied, 0 pending; 33 existing products, all hidden, no slugs. New modules `backend/src/modules/{storefront,media}/`, storage adapter `backend/src/shared/storage/mediaStorage.js`, admin UI `frontend/src/features/storefront/` (Storefront section for owners and managers). Small shared changes: route registry `parsers` step (body parsing after auth), `storefront.read`/`storefront.manage` capabilities, 4 public routes, `MEDIA_*` config (optional), raw `file` uploads in `apiClient`, `useMediaQuery` hook. Contract details: ARCHITECTURE.md › Storefront contract.

**Commands actually run and outcomes**

| Command                                      | Outcome                                                                                         |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `npm run db:migrate -- --target=test`        | applied 0016 on `nexops_test`                                                                   |
| `npm run lint`                               | ESLint clean; Prettier fails only on the same 5 untracked pack files as E00 (pre-existing)      |
| `npm test`                                   | PASS: backend 138/138 (+4 image validation), frontend 121/121 (+4 storefront)                   |
| `npm run build`                              | PASS; `StorefrontPage` chunk 29.5 kB (8.8 kB gzip); main chunk 385.8 kB (was 385.0)             |
| `npm run test:db`                            | PASS: 173/173 (+10 in `tests/db/storefront.test.js`)                                            |
| `PLAYWRIGHT_CHANNEL=msedge npm run test:e2e` | PASS: 89/89 (+4 Storefront in the width sweep, +1 owner flow in `tests/e2e/storefront.spec.js`) |

**Gate evidence (automated, synthetic fixtures):** Elora published and Noksha left in draft, with separate owners. Noksha's public store and catalog return 404. Draft, inactive and hidden products return 404 by slug and by numeric ID and are absent from search. Public DTOs carry no cost or stock count. Images of hidden products and of unpublished stores return 404. A cross-tenant read, write, image attach or image fetch returns 404/422. A clashing slug (`ELORA` vs `elora`) returns 409, reserved `admin` 400, and slugs are normalized. Invalid uploads: `text/plain` and SVG 415, SVG disguised as PNG 422, PNG declared as JPEG 422, truncated 422, empty 400, over the limit 413, anonymous 401; no stray files. Metadata (tEXt/EXIF) stripped. Roles: managers publish products but cannot change settings or publish the store; agents get 403. Logo, accent and visibility stay scoped per tenant. Legacy product API unchanged; existing products default to hidden.

**UI routes, widths, screenshots:** `/app/:businessId/storefront`, settings and products tabs at 360/375/390/768/1024/1440/1920, no horizontal overflow: `screenshots/commerce-e01/` (git-ignored). Fixes after review: (1) at 390 px the in-store switch was behind a horizontal table scroll, so phones now get a compact list; (2) on phones the preview pushed the form down, so the form now comes first; (3) toasts covered captures, so the spec waits for them to clear; (4) the vague "Option" label is now "Delivery option". Captures use reduced motion. Test images are solid-colour PNGs (no licensed product photos in the repo).

**Integration evidence:** none needed (local storage only). No provider calls.

**Blockers / environment:** none. Optional names: `MEDIA_STORAGE_DRIVER`, `MEDIA_LOCAL_DIR`, `MEDIA_MAX_UPLOAD_BYTES`. Known limits: local disk only (a durable driver is needed before multi-instance deploys), unused uploads are not cleaned up yet (E08), the customer pages `/store/:slug` come in E02.

**Next action:** wait for approval of E02 (customer storefront on these public APIs).

## E00 · Repository audit and baseline: PASS (2026-12-17)

Audit only, no app or DB changes. Baseline at `ec31bcb`: unit 134 + 116, test:db 163, e2e 84 (Edge), build pass; lint failed only on the untracked pack's 5 markdown files. Admin baseline screenshots in `screenshots/commerce-e00/admin-baseline/`. Findings carried into later phases are in ARCHITECTURE.md › Known risks. Repo `docs/` (API, ARCHITECTURE, DATABASE, DESIGN, SECURITY, META_APP_REVIEW) was deleted in `ec31bcb` but can be recovered from git. Remote branches `Tahas_Frontend` and `testing` not inspected. Messenger env names absent locally.
