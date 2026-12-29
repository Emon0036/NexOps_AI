# NexOps Commerce: release checklist (2.2)

Evidence recorded 2026-12-26 (Commerce 2.2, phase E08). Nothing has been deployed: there is no production host, database, domain or credential yet, and deployment needs the owner's explicit approval.

**Release decision: BLOCKED for public launch.** No critical or high security issue is open and every required suite passes. What remains are the external items in section 4. The store design now follows the NOVARA reference (section 3), with the listed exceptions.

Statuses: PASS (verified here), BLOCKED (needs an external party, host or credential), OPEN (accepted limit, documented).

What "verified" means here: **local** = run on this machine with synthetic data. **Sandbox** and **live**: nothing in this release was checked against a provider's sandbox or a live Meta, WooCommerce, email or payment account.

## 1. Mandatory gates

| Gate                                     | Status      | Command (run from `NexOps_AI/`)                                                                   | Evidence (local)                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint and format                          | PASS        | `npm run lint`                                                                                    | ESLint and Prettier clean                                                                                                                                                                                                                                                                                                                                |
| Dependency audit                         | PASS        | `npm audit --omit=dev --audit-level=high`                                                         | 0 known vulnerabilities in production packages                                                                                                                                                                                                                                                                                                           |
| Unit tests                               | PASS        | `npm test`                                                                                        | Backend 181/181, frontend 196/196                                                                                                                                                                                                                                                                                                                        |
| DB integration (clean schema)            | PASS        | `npm run test:db`                                                                                 | 361/361, migrations 0001–0032 from empty, as 5 parallel shards on private MySQL 8.0 servers                                                                                                                                                                                                                                                              |
| Upgrade of a real baseline copy          | PASS        | `npm run db:rehearse -w backend -- --dump=<backup.sql>`                                           | Two dev backups restored into scratch databases and migrated to 0032: the oldest (15 migrations) and the newest (31). Every row kept, 0 pending                                                                                                                                                                                                          |
| Browser suite (Edge)                     | PASS        | `PLAYWRIGHT_CHANNEL=msedge npm run test:e2e`                                                      | 107/107 plus session setup, as 5 shards with separate databases; the accessibility audit had 0 findings                                                                                                                                                                                                                                                  |
| Production build                         | PASS        | `npm run build`                                                                                   | React 319 kB (101 kB gzip) in its own chunk, entry 25 kB; store pages, account, checkout and editor are separate chunks                                                                                                                                                                                                                                  |
| Production start                         | PASS        | section 5, "Start check"                                                                          | Built app started with production settings on a scratch database over verified TLS: ready, Secure and HttpOnly cookies, HSTS, compressed assets, 404 for unknown stores and assets. It refuses to start with an http origin, open registration, no media folder, no proxy count or the local mail outbox, and logs an error on a database that is behind |
| Demo: one shop, two Pages (DEMO.md)      | PASS        | `tests/e2e/order-requests.spec.js`                                                                | One order of ৳2,580 with one ৳80 fee, referral Noksha and two category lines; in My Account after a reload; returning the shirt moves only its stock; the unrelated owner is refused                                                                                                                                                                     |
| Demo: two separate businesses            | PASS        | `tests/e2e/release-demo.spec.js`                                                                  | Guest COD order, tracking, admin, copilot; the second store sees none of it                                                                                                                                                                                                                                                                              |
| Account security and privacy             | PASS        | `storeAccounts.test.js`, `privacy.test.js`, `store-account.spec.js`                               | Verification, recovery, session revocation, separate accounts per store, account deletion with past orders, owner erasure                                                                                                                                                                                                                                |
| Shared stock and channels                | PASS        | `externalShared.test.js`, `mixedCheckout.test.js`, `orderRequests.test.js`, `sharedStore.test.js` | The store and a connected website wanting the last units at the same moment, coupon limits under load, one stock movement per event, revoked rights, draft secrecy, rollback                                                                                                                                                                             |
| Accessibility                            | PASS / OPEN | `audit()` in `tests/e2e/helpers.js`                                                               | See section 3                                                                                                                                                                                                                                                                                                                                            |
| Design matches the reference (DESIGN.md) | PASS / OPEN | side by side in `screenshots/commerce22-novara/compare/`                                          | Same composition and tokens, with exceptions: see section 3                                                                                                                                                                                                                                                                                              |
| Performance                              | PASS / OPEN | `tests/perf/queryBench.mjs`, `tests/perf/storeVitals.mjs`                                         | See section 3                                                                                                                                                                                                                                                                                                                                            |
| Security review                          | PASS        | section 2                                                                                         | 0 critical, 0 high open                                                                                                                                                                                                                                                                                                                                  |
| CI                                       | BLOCKED     | `.github/workflows/ci.yml`                                                                        | Updated (audit step, 5 browser shards, longer limits) but never run: this folder is not a Git repository with a remote                                                                                                                                                                                                                                   |
| Live integrations                        | BLOCKED     | section 4                                                                                         | Messenger, WooCommerce, email and AI answers are tested with fixtures only                                                                                                                                                                                                                                                                               |
| Deployment                               | BLOCKED     | none                                                                                              | No host or approval. Not deployed                                                                                                                                                                                                                                                                                                                        |

## 2. Security review

### Commerce 2.2 (0023–0032)

Scope: customer accounts and sessions, shared store and Page links, store editor, promotions, reviews and content, checkout, order requests, order emails, store chat, copilot reports and connected websites.

| Finding                                                                                                                                   | State                                                                          |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| **Medium:** an unused email-change link kept working after a password reset, so someone who had taken over an account could take it again | Fixed: a reset or password change cancels it                                   |
| **Medium:** shoppers could not delete their account                                                                                       | Fixed: Sign-in and security › Delete account (password and typed confirmation) |
| **Medium:** a database error could write the SQL statement and its values (such as an email address) to the log                           | Fixed: only the error code, number and place are logged                        |
| **Medium:** owner erasure left the shopper's account, contact messages and newsletter entry, and could race with a new order              | Fixed                                                                          |
| Low: signing in at the same moment as a reset or deletion could leave a session open                                                      | Fixed                                                                          |
| Low: email links carried their token in the query string, which proxies log                                                               | Fixed: the token is in the `#` part, which browsers do not send                |
| Low: `$&` in store text damaged share previews; private pages could be indexed                                                            | Fixed                                                                          |
| Low: password recovery said it had sent an email while email was off                                                                      | Fixed: answers `MAIL_UNAVAILABLE`                                              |
| Low: the server could start on a database that is behind the code                                                                         | Fixed: it logs an error naming the number of pending migrations                |
| OPEN (low): registration says when an email already has an account in that store                                                          | Accepted; attempts are limited                                                 |
| OPEN (low): repeated wrong passwords lock an email for 15 minutes, which someone else can cause                                           | Accepted; recovery still works                                                 |
| OPEN (low): one visitor can use up a store's daily AI answers; chat then goes to people                                                   | Accepted                                                                       |
| OPEN (low): a coupon's per-customer limit counts per account, so a new account gets a new allowance                                       | Accepted; use a total limit                                                    |

Checked without findings: tenant and store isolation on every new route, SQL parameters, uploads, CSRF, connected-website replay, AI prompts and product links, and coupon, stock and AI-quota races.

### Commerce 2.0 (0016–0022, 2026-12-17)

Scope: every route added in E01–E07 and E08 (storefront, media, checkout, tracking, web chat, copilot, external stores, operations, audit, erase), migrations 0016–0022, and the app-wide middleware.

| Area                                    | Result                                                                                                                                                                                                                                                                             |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Access control and IDOR                 | Every business route names one capability (`routing/registerRoutes.js`). The route inventory test pins the full list. Repositories always filter on `business_id`, so another tenant's IDs return 404. Re-checked for erase (manager 403, other tenant 404) and for the E07 routes |
| SQL injection                           | All values are bound parameters. Dynamic SQL fragments are constants, allowlisted columns or `?` lists. **Fixed (low):** admin, inbox and order search did not escape `%` and `_`. They now use `shared/sql.js › containsPattern`                                                  |
| XSS                                     | No `dangerouslySetInnerHTML` or `innerHTML`. Store share metadata is escaped server-side (tests cover `<script>` in names and descriptions). The document CSP is `script-src 'self'`; the API keeps `default-src 'none'`                                                           |
| CSRF and CORS                           | Origin and token checks on every state-changing `/api` request. CORS allows the single `APP_ORIGIN`. Cookies are HttpOnly and SameSite=Lax, and Secure with `__Host-`/`__Secure-` prefixes over HTTPS                                                                              |
| Uploads                                 | Raw image body; type sniffed from the bytes (JPEG, PNG, WebP), dimensions parsed, size capped, random storage key, `nosniff`. No SVG                                                                                                                                               |
| SSRF                                    | AI providers are an allowlist with fixed HTTPS base URLs. Store connections accept only exact `WOO_ALLOWED_ORIGINS`. Nothing fetches a user-supplied URL                                                                                                                           |
| Webhook replay                          | Meta: HMAC with a timing-safe compare, plus a unique event key. Woo: HMAC, and replays are de-duplicated by `(connection, digest)` with older versions ignored. Custom stores: bearer token, HMAC and a ±300 s timestamp                                                           |
| Guest abuse                             | Per-IP checkout limit, idempotent request keys, a per-chat message cap, AI answers per hour, and the daily AI quota reserved atomically                                                                                                                                            |
| Secrets and logs                        | pino redacts passwords, tokens, cookies, auth headers, secrets and API keys. Request logs omit query strings. Config errors name variables, never values                                                                                                                           |
| AI injection and leakage                | Shopper text is redacted (phones, emails) before reaching the provider. Replies with unverified links or prices are withheld. Product links are built server-side. AI never places orders or refunds                                                                               |
| Quota concurrency                       | Conditional `UPDATE … used < limit` per business, day and scope (E04)                                                                                                                                                                                                              |
| **Fixed (medium):** production config   | Production now refuses to start without `MEDIA_LOCAL_DIR` (images on ephemeral disk) or with `TRUST_PROXY_HOPS=0`. With 0, every visitor shares the proxy's rate-limit budget                                                                                                      |
| **Fixed (medium):** privacy obligations | Owner-only personal-data erasure added. Handled Meta webhook text and old sessions are now pruned (section 5)                                                                                                                                                                      |
| **Fixed (low):** crash handling         | An `uncaughtException` hook added. Both fatal hooks log once, shut down gracefully and exit 1                                                                                                                                                                                      |
| **Fixed (low):** chat language          | An English message containing `৳` got the Bangla fallback. Detection now uses Bengali letters only                                                                                                                                                                                 |
| **Fixed (low):** misleading status      | The Integrations page said "Qwen AI, set up in a later phase". It now shows the real AI provider state                                                                                                                                                                             |
| OPEN (medium, scale-out only)           | Rate limits are in memory, per process. **Run exactly one API instance**, or move the limits to a shared store first                                                                                                                                                               |
| OPEN (low)                              | Unused uploads are never deleted; the per-business image cap is checked without a lock (ARCHITECTURE risk 7)                                                                                                                                                                       |

## 3. Performance and accessibility (measured)

**Queries.** `node tests/perf/queryBench.mjs` on an empty, migrated test database: 20,000 products, 1,000 items shared by a second store, 5,000 customers, 60,000 orders with 120,000 lines. Median of 15 runs, local MySQL 8.0.

| Query                                      | Median           |
| ------------------------------------------ | ---------------- |
| Store: newest items                        | 14 ms (was 59)   |
| Store: page 200                            | 28 ms (was 62)   |
| Store: lowest price first                  | 45 ms (was 59)   |
| Store: category / collection / search      | 7 / 13 / 29 ms   |
| Store: one shared item / my orders         | under 1 ms       |
| Store: AI item lookup                      | 42 ms            |
| Admin: orders / search / category filter   | 59 / 86 / 82 ms  |
| Admin: products search / stock alerts      | 21 / 40 ms       |
| Admin: order outcomes, 30 days             | 59 ms            |
| Admin: order filter choices                | 246 ms           |
| Admin: shared lines to pack (60,000 lines) | 293 ms (was 312) |

Fixed: the catalog read every item of a store once shared items were added in 2.2; each half now stops at the rows the page needs. No new index was needed. OPEN: the last two grow with a store's whole order history; revisit them past about 50,000 orders.

**Store pages.** Production build served by the API (`WEB_DIST_DIR`), Edge, 390×844, 4× CPU slowdown, 150 ms delay, 1.6 Mbps. Median of 3 runs.

| Page          | FCP   | LCP: E08 → now | CLS   | Transfer: E08 → now |
| ------------- | ----- | -------------- | ----- | ------------------- |
| Elora home    | 1.8 s | 3.7 → 2.8 s    | 0.020 | 496 → 378 KB        |
| Elora catalog | 1.9 s | 3.7 → 2.9 s    | 0.014 | 497 → 332 KB        |
| Elora product | 1.8 s | 3.7 → 2.8 s    | 0.008 | 411 → 316 KB        |
| Noksha home   | 1.8 s | 3.8 → 2.8 s    | 0.060 | 436 → 380 KB        |

The gain comes from small font files for the taka sign, the accented word and the handwritten note, and from fewer script files (`frontend/vite.config.js`).

Fixed: the single-host mode sent scripts and styles uncompressed; they now go out as Brotli or gzip. A separate proxy must compress `/assets` itself. No CSP violation or console error in any run.

OPEN: 2.8 to 2.9 s is still above the 2.5 s target on this slow profile, because nothing paints until the JavaScript runs. Server rendering is the next step if the pilot needs it. Uploads are not resized; use images about 1600 px wide.

**Accessibility.** The browser suite audits the 2.2 pages at 360, 375, 390, 768, 1024, 1440 and 1920 px: language, h1, image text, names of controls, unique ids, page overflow and text contrast (WCAG AA). It covers the store, basket, checkout, account, requests, chat, store content, orders, promotions, store settings and copilot; the editor is audited at 390 px.

Fixed: grey, primary and danger text in the dashboard was just under the contrast limit (4.2–4.4:1) on tinted backgrounds, and the contact messages page had no main heading. The final run has 0 findings.

**Design.** The store pages were rebuilt from the NOVARA reference. Home, shop, product, wishlist, sign-in, register, account, cart drawer, cart and the first checkout step were compared side by side at 390 and 1440 px, using the reference's sample products. Computed styles (font, size, weight, colour, radius, padding) were measured on both sides: `screenshots/commerce22-novara/computed-styles.txt`. This is a close match by eye and by those measurements, not a pixel-difference result. The reference has no page of its own for order tracking; ours uses the same parts. Checkout steps 2 to 4, order pages and dark mode were checked on our side only.

Intentional exceptions:

| Reference                                                                          | Store                                                                     |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Store setup button, admin demo, currency switch                                    | Left out: owner tools stay in the dashboard; one store currency           |
| Review totals, "bought this month", "most loved", press names, "only 6 left"       | Left out: only published reviews from verified buyers are shown           |
| Hero figures and handwritten note                                                  | Real delivery terms from the store settings; the note shows only with COD |
| "Was" prices and discount stickers on cards                                        | Left out: products have no earlier price. Offers show in the sale block   |
| Product cards inside the sale block                                                | The running offers, with a countdown on server time                       |
| Compare, rating and colour filters, "often goes home with it", add-ons in the cart | Left out: no data behind them                                             |
| Google and Apple sign-in, reward points, saved cards, social links                 | Left out: not supported                                                   |
| Coupon in the cart                                                                 | At checkout, where the server can check it                                |
| Category and brand checkboxes; "Load more"                                         | One category and one brand at a time; numbered pages that can be shared   |
| Slides change by themselves                                                        | The shopper changes them                                                  |
| Controls 32 to 40 px high                                                          | At least 44 px                                                            |

Accessibility on the production build: 488 checks over 30 page states at seven widths in light and dark, plus 210 for the signed-in journey. No overflow, contrast, naming or overlap finding was left. Text over photos is not measured by this check. No screen reader, axe or Lighthouse run was made.

## 4. External requirements (BLOCKED until provided)

1. **HTTPS host and domain.** `APP_ORIGIN` must be `https://…`; config refuses `http` in production. Terminate TLS at a proxy and set `TRUST_PROXY_HOPS` to the number of proxies. Run exactly one API instance (section 2).
2. **Same-origin routing.** Either:
   - **Single host:** set `WEB_DIST_DIR` to the absolute path of `frontend/dist`. The API serves the app with history fallback, an immutable cache for `/assets`, the document CSP, and server-rendered share previews on `/store/*`.
   - **Proxy:** send `/api/*` and `/socket.io/*` (WebSocket upgrade) to the API and everything else to `frontend/dist`, falling back to `index.html`. With this option, store share previews show the app defaults (section 6).
3. **Production database.** MySQL 8.0 or newer with TLS (`DB_SSL_MODE=verify`, `DB_CA_PATH` if needed), a least-privilege user and automated backups. Migrations need `--allow-remote` (section 5).
4. **Durable media storage.** `MEDIA_LOCAL_DIR` on a persistent, backed-up volume. Or `MEDIA_STORAGE_DRIVER=database` on a host without a permanent disk; Render uses this ([DEPLOY](../DEPLOY.md)).
5. **Secrets.** New values, never the development ones:
   - `JWT_ACCESS_SECRET`, `CSRF_SECRET`, `COMMERCE_ENCRYPTION_KEY`, `TOKEN_ENCRYPTION_KEY` or `CHANNEL_TOKEN_ENCRYPTION_KEY`.
   - Optional: `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`, `GROQ_API_KEY`.

   Keep them in the host's secret store, never in files in the repository.

6. **Meta (Messenger).** Business verification, app review and Advanced Access for `pages_messaging` (plus the page permissions the app requests) before any Page other than the developer's own can connect. Until Meta approves, Messenger works only for app roles in development mode. **Public Meta access is not claimed.**

   Register these with Meta:
   - OAuth redirect: `META_OAUTH_REDIRECT_URI = APP_ORIGIN + /oauth/meta/callback`.
   - Webhook: `APP_ORIGIN + /api/v1/webhooks/meta`.

7. **AI provider.** A real `GROQ_API_KEY` and `AI_MODEL`, checked with `npm run ai:models -w backend`. The e2e suite never calls a provider, so live AI answers were verified only in the earlier Phase 08 smoke test.
8. **Payments.** COD only. Payment status records what staff did; nothing moves money. Online payment (bKash, Nagad, SSLCOMMERZ) needs an approved merchant account, a sandbox and a reviewed integration first. Each store needs its own shipping, returns and privacy text, which the owner fills in under Store settings.
9. **Staff accounts.** Production requires `REGISTRATION_MODE=closed`: staff email verification and password recovery do not exist, so businesses join by invitation only. Shoppers do have both, but they need item 11.
10. **Privacy.** Publish a platform privacy notice covering what is stored (section 5), the AI processor (Groq) and Meta, and how to ask for erasure. Store owners act on erasure requests with the erase action.
11. **Email provider.** Only a local outbox exists, and production refuses it. Without a provider, shoppers cannot confirm an address, recover a password or get order emails, and the newsletter cannot confirm sign-ups. A provider needs a small transport beside `outbox`, `MAIL_FROM` on a domain with SPF and DKIM, and delivery in the background, so response time does not reveal who is subscribed.
12. **Connected websites.** `WOO_ALLOWED_ORIGINS` and a real WooCommerce store for a first check (runbook, 2.2 E06).
13. **Monitoring.** Ship JSON logs from stdout to a log service and alert on `level >= 50` (error) and `level = 60` (fatal: unhandled errors, failed startup config). Poll `GET /api/v1/health/ready` (503 when the database is unreachable). Restart the process on exit (systemd, a container restart policy or similar).

## 5. Data handling, backup and migrations

Retention:

| Data                             | Kept                                                                                                    | How it is removed                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Website chats                    | `WEB_CHAT_RETENTION_DAYS` (30) after the last message                                                   | Hourly job in the API process                                                                                                                                                                                                                                                                                                                                                              |
| Meta webhook queue               | Text cleared 1 day after handling; row deleted after 30 days. Failed events lose their text immediately | Same hourly job (`db/retention.js`)                                                                                                                                                                                                                                                                                                                                                        |
| Sessions                         | Deleted 30 days after expiry or revocation                                                              | Same hourly job                                                                                                                                                                                                                                                                                                                                                                            |
| Guest tracking links             | `ORDER_TRACKING_TTL_DAYS` (60); only a hash is stored                                                   | Expire. Erasure also cancels the link                                                                                                                                                                                                                                                                                                                                                      |
| Orders and customers             | Kept for the books                                                                                      | Owner: Customers › View › **Erase personal details** (type `ERASE`). Clears name, phone, email, area and notes, the order shipping snapshot and notes, the tracking link, and unprocessed store-import payloads, plus the account, contact messages and newsletter entry with the same email. Refused while an order is still in progress. Totals stay; an audit entry records counts only |
| External store payloads          | Encrypted; cleared after processing                                                                     | Worker; erasure clears leftovers                                                                                                                                                                                                                                                                                                                                                           |
| Shopper accounts                 | Until deleted                                                                                           | The shopper: Sign-in and security › Delete account. Removes sign-in, sessions, addresses, basket, wishlist, saved chats and links. Orders and requests stay without the account; reviews show "Former customer". Delivery details stay on orders until the owner erases the customer                                                                                                       |
| Shopper sessions and email links | 30 days after expiry; links 7 days after use or expiry                                                  | Same hourly job                                                                                                                                                                                                                                                                                                                                                                            |
| Contact messages                 | 365 days                                                                                                | Same hourly job, or Inbox › Contact › Delete (owner or manager)                                                                                                                                                                                                                                                                                                                            |
| Newsletter                       | Never-confirmed entries 7 days; confirmed and unsubscribed entries stay                                 | Same hourly job; owner erasure                                                                                                                                                                                                                                                                                                                                                             |
| Order email records              | 90 days after they finish; hold no address or text                                                      | Same hourly job                                                                                                                                                                                                                                                                                                                                                                            |
| Audit log                        | Kept                                                                                                    | Contains IDs and field names, never values                                                                                                                                                                                                                                                                                                                                                 |
| Uploaded images                  | Until replaced                                                                                          | Manual (risk 7)                                                                                                                                                                                                                                                                                                                                                                            |

A buyer's details re-imported from a connected WooCommerce store come back on the next update of that order; erase them in the store too.

**Backup** (daily, and before every migration):

1. Dump the database:

   ```
   mysqldump --single-transaction --default-character-set=utf8mb4 --no-create-db -h <host> -u <user> <db> > nexops-<date>.sql
   ```

   Supply the password through the `MYSQL_PWD` environment variable, never on the command line.

2. Copy `MEDIA_LOCAL_DIR` at the same time.
3. Check the dump ends with `-- Dump completed`.

**Restore drill:** `npm run db:rehearse -w backend -- --dump=nexops-<date>.sql`. It restores into `TEST_DB_*` only, applies pending migrations and fails if any row is lost.

**Real restore:**

1. Create an empty database.
2. Load the dump: `mysql … <newdb> < nexops-<date>.sql`.
3. Restore the media folder.
4. Point `DB_NAME` at the new database and restart.
5. Run `npm run db:migrate -- --status`.

**Start check** (production settings, before traffic is sent): the process exits and names the missing variables if any are wrong. After it starts:

1. `GET /api/v1/health/ready` answers 200.
2. The log has no "pending migrations" error.
3. A store page shows its own title, and `/assets/*` has `Content-Encoding`.

**Migrations** are forward-only with checksums, and applied files are never edited. Per release:

1. Back up.
2. Rehearse on a copy (`db:rehearse`).
3. Run `npm run db:migrate -- --status`.
4. Run `npm run db:migrate` (add `--allow-remote` for a remote host) before starting the new code.

The current head is 0032. Every Commerce migration is additive. E08 adds none. To recover from a failed migration, follow the notes at the top of its SQL file.

## 6. Public metadata and SEO

With `WEB_DIST_DIR`, `/store/<slug>` and `/store/<slug>/products/<slug>` return server-rendered `<title>`, description, canonical URL, Open Graph tags (product image or store hero/logo) and a Twitter card. Journal posts and the about, questions and policy pages have their own titles. Cart, checkout, tracking, account, wishlist and newsletter pages are `noindex`, and an unknown store returns 404 with `noindex`.

Not done:

- No sitemap or `robots.txt`.
- No structured data (Product/Offer JSON-LD).
- Pages are not server-rendered; the HTML is the app shell plus head tags.
- In proxy-only deployments, crawlers see the app's default title.
- Social preview images are the owner's uploads, used as they are, not cropped to 1200×630.

## 7. Demo script (about 5 minutes)

Use a development database only. `DEMO_PASSWORD=<12+ characters> npm run demo:seed -w backend` creates two separate demo businesses; it refuses production and remote hosts.

**One shop, two Pages** (`NexOps_Commerce_22/DEMO.md`). Linking a Page for real needs Meta (section 4, item 6). Until then, show this part from `order-requests.spec.js` and `screenshots/commerce22-e07/`.

1. Open the store from the Noksha link and register.
2. Add the ৳1,000 shirt. Open the Elora collection: same header, same sign-in, same basket. Add the ৳1,500 fragrance.
3. Check out once: ৳2,580 with one ৳80 fee. Reload and open the order in My Account.
4. In admin, show the order total, both stock balances and the referral. Return the shirt: only its stock moves.
5. Sign in as the other owner: the order is not there.

**Two businesses** (seeded). Open `/store/elora-demo` as a guest, ask the chat for a fragrance, order two with cash on delivery, then confirm it in Orders. Switch to Noksha: none of it is visible.

**If something goes wrong:** run the seed again; it skips businesses that exist. To start over, use a new development database. Never reset one with real data.
