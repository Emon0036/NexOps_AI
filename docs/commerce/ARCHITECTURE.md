# NexOps Commerce 2.0: architecture baseline

Durable contracts only. Audited at local HEAD `ec31bcb` (main, in sync with origin, clean apart from the untracked `NexOps_Commerce/` pack) on 2026-12-17. Local code wins over the reference repo described in the pack's CONTRACT.md.

## Stack (verified)

- Node 26.13 (engines `>=24`), npm 11.20, npm workspaces `backend` + `frontend`, ESM.
- Backend: Express 5, pg (raw parameterized SQL, no ORM; pool adapter in backend/src/db/pool.js), Zod 4, jose (JWT), bcrypt, helmet, express-rate-limit (in-memory), pino, socket.io.
- Frontend: React 19, React Router 8 (data router, lazy route chunks in `frontend/src/app/pages.js`), Tailwind 4 with CSS-variable tokens (`frontend/src/index.css`), lucide-react, recharts. Fonts: Inter Variable and Hind Siliguri (Bengali), both self-hosted via `@fontsource`. No serif face installed.
- Postgres 17 (Neon in production, local Postgres for development, CI uses postgres:17). Forward-only migrator with SHA-256 checksums in `schema_migrations` (`backend/src/db/migrator.js`); no down/reset command.

## Request pipeline (reuse, do not bypass)

`createApp` (`backend/src/app.js`): request context → helmet (JSON-only CSP `default-src 'none'`) → CORS (exactly one `APP_ORIGIN`, credentials) → per-IP API limit 300/min → cookie parser → raw bodies for Meta, WooCommerce and custom orders → JSON 100 kb → **trusted Origin + signed double-submit CSRF on every non-GET** (exempt list: `CSRF_EXEMPT_PATHS`) → route registry.

Route registry (`backend/src/routing/registerRoutes.js`) is the single entry point:

- `access: 'public'` must be listed in `PUBLIC_ROUTES` (including the two E06 machine-to-machine POST routes with separate signature validation).
- Paths under `/businesses/:businessId` must use `access: 'business'` plus a known capability; the chain is auth → active membership in an active business (404 otherwise) → `requirePermission` → limits → Zod validate → handler.
- Roles → capabilities: `backend/src/shared/security/permissions.js` (owner ⊃ manager ⊃ agent; viewer separate). Deny by default.

## Commerce decisions for E01–E08

| Concern               | Decision                                                                                                                                                                                                                                                         |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Admin API             | Existing `/api/v1/businesses/:businessId/...` with new capabilities added to `permissions.js` (e.g. `storefront.read`, `storefront.manage`); no role table changes.                                                                                              |
| Public API            | `/api/v1/storefronts/:slug/...`; each route added deliberately to `PUBLIC_ROUTES`. Tenant resolved server-side from a **published** slug only. Needs its own public DTOs and per-slug + per-IP limits.                                                           |
| Public routes in SPA  | `/store/:slug/*` added to `frontend/src/app/routes.jsx` outside `RequireAuth`, as a separate lazy chunk with storefront primitives (do not import the admin shell).                                                                                              |
| Guest mutations       | Same-origin SPA, so the existing Origin + CSRF middleware works for checkout and web chat. Guest identity = new opaque, hashed, expiring token (separate from admin session cookies).                                                                            |
| External stores (E06) | Signed server-to-server requests only. No browser embeds or widening of global CORS.                                                                                                                                                                             |
| Catalog               | Reuse `products` (SKU = sellable unit). Add slug, visibility/publish, images in new columns/tables. No parallel catalog or stock tables.                                                                                                                         |
| Order creation        | One transactional path: `operations.service.js#createOrder`. Store/external sources call it (refactor to accept an explicit actor/source) rather than copying it.                                                                                                |
| Stock                 | Decrement **once at creation**; restore on `cancelled`/`returned`. Never adjust on confirm or external sync. Rows locked `FOR UPDATE` in ascending product id.                                                                                                   |
| Money                 | `DECIMAL(12,2)` in SQL; BigInt minor units in service (`cents`/`decimal` helpers, local to operations; extract to a shared helper when a second module needs them). Currency per business (`businesses.currency`, default BDT); `orders.currency` exists.        |
| AI                    | Reuse `ai.provider.js` (Groq, timeout, max tokens), `parseSuggestion` source/secret checks and `ai_usage`. Customer AI gets its own context builder, public DTO and usage kind. Admin copilot extends `buildInventoryContext` with deterministic SQL aggregates. |
| Realtime              | Socket.IO rooms authenticated by the admin access cookie + inbox membership. Guest web chat must not join admin rooms; use polling or a separate guest namespace.                                                                                                |
| Media                 | Done in E01 (see Storefront contract). `businesses.logo_ref` stays unused; store logos live in `storefronts.logo_media_id`.                                                                                                                                      |

## Storefront contract (E01)

Modules: `backend/src/modules/storefront/` (settings, catalog publishing, public API) and `backend/src/modules/media/` (upload, delivery). Admin UI: `frontend/src/features/storefront/` at `/app/:businessId/storefront`.

| Route (under `/api/v1`)                                   | Access                                     |
| --------------------------------------------------------- | ------------------------------------------ |
| `GET /businesses/:id/storefront`                          | `storefront.read` (owner, manager)         |
| `PUT /businesses/:id/storefront`                          | `storefront.manage` (owner)                |
| `PATCH /businesses/:id/storefront/status`                 | `storefront.manage`                        |
| `GET /businesses/:id/storefront/products`                 | `storefront.read`                          |
| `PATCH /businesses/:id/storefront/products/:productId`    | `products.write` (visible, slug, images)   |
| `POST /businesses/:id/media` (raw image body)             | `products.write`, 60 uploads/15 min/user   |
| `GET /businesses/:id/media/:mediaId/content`              | `products.read`                            |
| `GET /storefronts/:slug`, `/products`, `/products/:pslug` | public, 120/min/IP, `Cache-Control: 30 s`  |
| `GET /media/:mediaKey`                                    | public, 1200/min/IP, skips the general cap |

- Public = store `published` + business `active` + product `storefront_visible` + product `status='active'`. Anything else is 404 (`STORE_NOT_FOUND` / `PRODUCT_NOT_FOUND`); public routes take slugs only, never IDs. Public DTOs carry no cost, exact stock (only `inStock`), product IDs or member data.
- A public image is served only while a published store shows it (logo, hero, or a visible active product's photo); members load any of their own images through the business route.
- Slugs: lowercase ASCII words joined by hyphens, normalized on the server. Store slug 3–48 chars, globally unique, reserved words refused; product slug unique per business, generated from name → SKU → `item-<id>` (Bangla names fall back to the SKU).
- Uploads: JPEG, PNG or WebP only, recognized by their bytes and matching the declared type; ≤ `MEDIA_MAX_UPLOAD_BYTES` (5 MiB), ≤ 6000 px a side, ≤ 36 MP; EXIF/XMP/IPTC/text chunks removed without re-encoding; ≤ 1000 images per business. Storage keys are random (`[A-Za-z0-9_-]{32}.ext`). Drivers: local disk (`MEDIA_LOCAL_DIR`, default `backend/storage/media`) or database (`media_blobs` bytea, for hosts without a permanent disk); see `backend/src/shared/storage/mediaStorage.js`.
- Settings writes use explicit INSERT or UPDATE, never a bare upsert, which could also fire on the slug key and overwrite another tenant's row.
- Tenant accent: server and preview compute button text colour (WCAG contrast); the admin warns below 4.5:1 on white.
- Policies are plain text (no HTML), so E02 renders them as text, without a sanitizer.
- Store look: `storefronts.look` varchar + CHECK ('modern','editorial'), default `modern` (migration 0017), in the admin and public DTOs.
- Cart lookup: `GET /storefronts/:slug/products?slugs=a,b` (1–30 slugs, deduped) returns current price and `inStock` for those still public, on one page; unknown or hidden slugs are left out.

## Customer storefront (E02)

`frontend/src/features/store/`, routes `/store/:slug` (home), `/products` (`q`, `category`, `sort`, `page` in the URL), `/products/:productSlug`, `/cart`, `/pages/{shipping,returns,privacy}`, `/contact`; all outside `RequireAuth`, lazy chunks (layout 8.7 kB). On `/store/*` the AuthProvider starts anonymous and skips `GET /auth/me`, so shoppers send no session requests.

- **Superseded by the NOVARA design (2.2):** `store.css` holds the tokens (`--s-*`, `--n-*`; theme overrides `--t-*`) and starts with the layer order, because it can load before `index.css`. Dark mode follows the shopper's choice (`colorMode.js`, kept per store in localStorage), else the published theme. `data-look` no longer changes the design. Small font cuts are in `features/store/fonts/`. Filters read `GET /storefronts/:slug/facets` (public, same limit and cache as the catalog). The next point describes 2.0.
- Theming: `store.css` in `@layer components`, scoped to `.store[data-look]`; light only (`color-scheme: light`), tenant accent and server-computed accent text as CSS variables. Modern: Inter headings, denser grid. Editorial: Newsreader Variable headings (OFL, `@fontsource-variable/newsreader`), warm paper, asymmetric hero. Hind Siliguri covers Bangla in both.
- Cart: `localStorage` key `nexops:cart:v1:<storeSlug>`, slugs and quantities only (≤ 30 lines, qty 1–10, sanitized on read), read through `useSyncExternalStore`, synced across tabs. Prices and stock always come fresh from the slug lookup; sold-out and unavailable lines are excluded from the estimated subtotal. No checkout until E03: the cart shows the store's phone and email.
- Metadata: title, description and canonical are set client-side. Crawlers that do not run JS see the app shell; server-rendered metadata and Open Graph images are an E08 item.

## Guest checkout and orders (E03)

One order path for every source: `backend/src/modules/operations/orderPlacement.js` (`placeOrder`). Admin `POST /businesses/:id/orders` (source `manual`) and the storefront (source `storefront`) both call it; E06 adapters must too (source `external`).

| Route (under `/api/v1`, public)          | Limit (per IP)                    | Purpose                                     |
| ---------------------------------------- | --------------------------------- | ------------------------------------------- |
| `POST /storefronts/:slug/checkout/quote` | 60/min                            | Server prices, stock state, delivery, total |
| `POST /storefronts/:slug/orders`         | `CHECKOUT_ORDERS_PER_10_MIN` (20) | Place a COD order (201; 200 for a replay)   |
| `POST /storefronts/:slug/orders/track`   | 30/min                            | Order status for an opaque token            |

- Guest mutations go through the app-wide Origin + signed double-submit CSRF checks (anonymous CSRF keys work). Responses are `no-store`. The guest actor has no user ID (audit and movements record `NULL`), never the owner.
- Invariants in `placeOrder`: lock order store row (shared) → customer → products by ascending ID (exclusive). Under these locks it re-checks product visibility/status, price, stock and delivery fee. Discount ≤ subtotal. `expectedTotal` must equal the server total (else 409 `QUOTE_CHANGED` with a fresh quote). Stock is decremented once per line with one movement. Order, items, stock, movements and audit commit together. One retry on deadlock.
- Idempotency: `(business_id, request_key)` unique plus `request_hash` (SHA-256 of the normalized payload). Same key and payload returns the original order, even for a concurrent duplicate (caught on the unique key). Same key, different payload is 409 `IDEMPOTENCY_KEY_REUSED`. Orders from before 0018 (no hash) keep the old replay. The storefront answers a retry before re-validating the cart. The browser makes one key per distinct submission.
- Tracking: 32 random bytes (base64url) returned once; only its SHA-256 hex is stored (`tracking_token_hash`, unique) with `tracking_expires_at` (`ORDER_TRACKING_TTL_DAYS`, default 60). A replay issues a new token (the old one stops working). The token sits in the URL fragment (`/store/:slug/orders/track#<token>`) and is sent in a POST body, so it reaches neither server logs nor Referer headers. Unknown, expired and other-store tokens are indistinguishable (404). The guest DTO shows name, city/area and a masked phone, never the address line, email or IDs.
- Customers: a guest is linked to the oldest customer of that business with the same normalized phone (share-locked, never modified or shown to the guest); otherwise a new customer is created. The order keeps its own shipping snapshot. Prank orders under someone else's phone are possible (as with any COD form); owners see them as pending.
- Payment: COD only, `payment_status = 'pending'` (not `cod`, which analytics counts as revenue; see risk 3). No payment success is ever recorded automatically.
- Cancel/return: unchanged server rules (pending/confirmed/processing → cancelled; shipped/delivered → returned). The order row lock makes a repeated or concurrent cancel a no-op, so stock is restored once.
- Quote shows `maxQty` (capped at 10) only when the asked quantity exceeds stock; it never shows stock counts otherwise.
- Admin events: no realtime push for orders. The Orders page reloads on window focus and has a Refresh button (documented fallback; the Socket.IO rooms are inbox-scoped).
- Currency: new orders take the business currency (previously hard-coded `BDT`).

## Website customer chat (E04)

Module `backend/src/modules/webchat/` (routes, schemas, repository, service, `webchat.ai.js`, retention job); widget `frontend/src/features/store/ChatWidget.jsx` (lazy chunk, only when `storefronts.ai_chat_enabled`); staff view `frontend/src/features/inbox/WebChatInbox.jsx` (Unified Inbox › Website chat).

| Route (under `/api/v1`)                               | Access                      | Purpose                                            |
| ----------------------------------------------------- | --------------------------- | -------------------------------------------------- |
| `POST /storefronts/:slug/chat`                        | public, 30/min/IP           | Resume a chat by token (no row is created)         |
| `POST /storefronts/:slug/chat/messages`               | public, 12/min/IP           | Send; creates the chat on first message (201)      |
| `POST /storefronts/:slug/chat/sync`                   | public, 40/min/IP           | Messages after an ID (shopper polls while staffed) |
| `POST /storefronts/:slug/chat/handoff`                | public, 10/min/IP           | Ask for a person (status `waiting`)                |
| `POST /storefronts/:slug/chat/delete`                 | public, 10/min/IP           | Shopper deletes the chat and its messages          |
| `GET /businesses/:id/web-chats`, `/web-chats/:chatId` | `inbox.read`                | List (filters open/ai/closed/all) and thread       |
| `POST /businesses/:id/web-chats/:chatId/messages`     | `inbox.reply`, 60/min       | Staff reply (takes the chat over, idempotent)      |
| `PATCH /businesses/:id/web-chats/:chatId`             | `inbox.reply`               | Status `human` / `ai` / `closed` (audited)         |
| `DELETE /businesses/:id/web-chats/:chatId`            | `inbox.manage` (owner, mgr) | Delete (audited)                                   |

- Separate tables, not the Messenger inbox: `channels` is Messenger-only (platform enum, token CHECK) and the Messenger send path calls Meta, so website chats live in `web_chat_sessions` / `web_chat_messages` (migration 0019) and are shown next to Messenger in the inbox. Nothing in `webchat` imports the Messenger module; Messenger auto-pilot and receipts are untouched.
- Shopper credential: 32 random bytes (base64url) returned once on the first message, kept in `localStorage` `nexops:chat:v1:<slug>`, stored only as SHA-256 hex. Sent in POST bodies, never in URLs. A token works only on its own store and only within the retention window. Tenant comes from the published slug; staff routes from membership; another tenant's chat ID is 404.
- Statuses: `ai` (assistant answers), `waiting` (shopper asked for a person), `human` (staff replied or took over; assistant silent), `closed` (a new shopper message reopens it as `waiting`). Staff can hand a chat back to `ai`.
- Assistant answers only when the store has chat on, `AI_*` is configured and the owner accepted the AI data-sharing notice (`ai_settings.disclosure_accepted_at`). Otherwise, and on quota, timeout (≤ 15 s for public calls) or provider errors, the shopper gets a fixed fallback (English or Bangla) offering a person; the request still succeeds, and checkout never depends on it.
- Context (`webchat.ai.js`): published, active products only (name, category, price, in/out of stock, description ≤ 280 chars; no SKU, cost or stock counts), max 12, ranked by Bangla-aware word overlap with the latest message; a spending ceiling in the message ("under 2000", "৳২,০০০ এর মধ্যে") filters by price; the page product and cart items are pinned. Plus delivery options, shipping/returns policies, the owner's AI knowledge entries and the last 10 messages, with e-mails and 8+-digit numbers redacted. No customers, orders, finance or other tenants.
- Output checks: the reply must be the agreed JSON (`reply, needsHuman, reason, sources, products, addToCart`). Product refs must be in the context; cards are rebuilt from live DB data at display time (unpublished products drop out). An add-to-cart offer needs a listed in-stock product, quantity 1–10 and a shopper message asking to add/buy; the cart changes only when the shopper presses Add to cart. Amounts written with a currency must be a real price, fee or the shopper's own number, otherwise the text is replaced with a safe sentence. Links and credentials are stripped. Order status is never answered by AI: "Check an order" reads orders saved on the device through the tracking-token endpoint, and signed-in shoppers get their own orders from the database (see Commerce 2.2 · E04).
- Quota (fixes risk 2): `ai_quota_days` (business, UTC day, scope) counters reserved with a conditional `UPDATE … used < limit` before every provider call, for all AI features. Public chat reserves its own share (`AI_STOREFRONT_DAILY_LIMIT`) and the shared `AI_DAILY_BUSINESS_LIMIT` in one transaction. The first reservation of a day seeds from `ai_usage`. Usage rows: kind `storefront`, `user_id` NULL, metadata only. Per chat: `WEB_CHAT_MESSAGES_PER_SESSION` (40) shopper messages and 20 AI answers per hour.
- Duplicates: `(session_id, client_message_id)` unique, so a resent message returns the saved message and its answer (`replayed: true`); `(session_id, reply_to_id)` unique allows one answer per message even under concurrency. Staff replies use `clientRequestId` the same way.
- Retention and deletion: chats are deleted `WEB_CHAT_RETENTION_DAYS` (30) after their last activity (hourly job in `server.js`, batches of 500; expired tokens stop working at once). Shoppers can delete their chat; owners and managers can delete any. Guest chats store no name, phone, e-mail or IP; a chat saved to an account points at that account (Commerce 2.2 · E04). Message text is whatever the shopper typed.
- Realtime: `createApp` exposes `app.locals.realtime`; `server.js` sets its `io`, and chat events emit `webchat:updated` (IDs only) to the existing `inbox:<businessId>` room. The staff view polls every 15 s when the socket is down; the shopper polls every 5 s while a person handles the chat (no public socket).
- Disclosure: the widget says answers come from an AI assistant using the store's products and policies, may be wrong, and that prices on cards are current; it warns against sharing passwords or payment details and links the privacy policy when there is one.

## Data model notes

- Migration head **0020** (`0020_external_stores.sql`, four additive tables, applied to test and dev). Before it, **0019** (`0019_add_web_chat.sql`: `ai_usage.kind` adds `storefront`; new `ai_quota_days`, `web_chat_sessions`, `web_chat_messages`). Applied to both the test DB and `nexops_dev` after a dev backup. Before it, **0018** (`0018_add_checkout.sql`: `orders.source`, `request_hash`, `shipping_*`, `delivery_label`, `customer_note`, `tracking_token_hash` (unique), `tracking_expires_at`; `order_items.product_sku`, `unit_cost`). Applied to the test DB and `nexops_dev`. Before it, **0017** (`0017_add_storefront_look.sql`: `storefronts.look`). Before it, **0016** (`0016_create_storefront.sql`: `media_assets`, `storefronts`, `storefront_delivery_options`, `product_images`, plus `products.slug`, `storefront_visible` (default FALSE), `storefront_published_at` and `UNIQUE (business_id, id)`); next free number **0021**. Never edit applied migrations (checksums are enforced; collaborators once edited applied files, see commit `007d660`).
- Commerce tables (0007): `products`, `inventory_movements`, `customers`, `orders`, `order_items`, `expenses`. `orders` has `request_key` unique per business, `currency`, `payment_method` (COD/bKash/Nagad), status and payment_status enums.
- Order source, shipping snapshot, unit-cost snapshot, tracking hash and request hash were added in 0018. Delivery option IDs change whenever store settings are saved (options are replaced), so a checkout with an old ID gets 409 `DELIVERY_OPTION_CHANGED` and a fresh quote.
- Tenant integrity: `products` now has `UNIQUE (business_id, id)` and `product_images` uses composite FKs. `order_items` and `inventory_movements` still reference products by ID only; E03 can add composite FKs to them additively.

## Known risks carried into phases (baseline behaviour, not regressions)

1. (Resolved in E03.) Order request keys are bound to a payload hash, and concurrent duplicates replay instead of failing with 500.
2. (Resolved in E04.) AI calls reserve the daily quota atomically in `ai_quota_days` before the provider call; parallel calls can no longer exceed `AI_DAILY_BUSINESS_LIMIT`.
3. (Resolved in E07.) Payment status changes have no transition rules, and analytics counts `payment_status IN ('paid','cod')` as revenue even before delivery. E05 reports use paid-only rules below. Legacy analytics and payment transitions remain for E07.
4. (Resolved in E07: returns take an explicit `restock` choice, default true.) `returned` automatically restocks every item. Keep for compatibility; E07 may add a restock choice through an explicit, documented migration.
5. (Documented in E08: run exactly one API instance.) Rate limits use in-memory stores, so they are per process. This is fine for one instance; moving them to a shared store comes before any scale-out.
6. (Reduced in E08: 356 kB, 113 kB gzip, with the dashboard shell in its own chunk.) A main bundle of 385 kB (122 kB gzip) means the storefront must stay a separate chunk.
7. (E01) Uploaded images that end up unused stay on disk and count toward the per-business cap; Still open after E08 (low; see RELEASE_CHECKLIST). The image cap is checked before insert without a lock, so parallel uploads can pass it by a few.

## Phase boundaries

E01 store config + catalog publishing + media + public read APIs · E02 `/store/:slug` UI · E03 guest checkout, COD, tracking, single order path · E04 storefront Customer AI · E05 admin copilot · E06 external store adapters (WooCommerce first) · E07 operations, finance rules, Messenger product links, payments only with approved gateway · E08 security, performance, deployment, demo.

## E05 · Business copilot

- Business routes: GET `/ai/copilot` gives a daily snapshot without a provider call. POST accepts a question (500 characters) and optional inclusive ISO `from` and `to` (up to 366 days). Both require `orders.read`. The service checks every detected topic before querying: inventory and movements require `inventory.read`, finance requires `finance.read`, buyers require `customers.read`. Agents see order facts, not expense, cost, profit or inventory reports. Viewers are denied. Existing owner-only `/ai/assistant` remains available as Inventory detail.
- Fixed Asia/Dhaka reporting days (UTC+06, no business timezone setting): UTC start inclusive, following midnight exclusive. Relative phrases today, yesterday, last 7/30 days and this month override the date picker. Database snapshot time is returned as UTC. Stock is always live. Movements use creation time and include reversals; expenses use their calendar date. Buyer counts are distinct customer IDs; repeat means multiple eligible orders within one period, compared with the immediately preceding equal-length period. Product ranking is the top five by units ordered, not revenue.
- Orders and reports share the same SQL filter. Eligible = current status neither cancelled nor returned and payment neither void nor refunded. Order value sums stored totals (discount already deducted, delivery included). Pending means eligible with order status pending. Collected/paid revenue is only eligible orders marked paid, never unpaid COD. Attribution is by order creation, not collection date; later status changes restate the period. Part refunds are recorded since Commerce 2.2 E07 (below). No independent payment verification. Legacy Analytics still counts COD; do not use it to reconcile cash.
- Estimated profit = paid revenue minus paid lines’ quantity × historical unit cost minus period expenses. No current-cost substitution. A missing paid line or cost makes COGS and profit unavailable. Currency mismatch suppresses affected totals; no conversion. Expenses are assumed in business currency. SQL DECIMAL and BigInt minor units handle arithmetic.
- Links use `/orders?scope=eligible|paid&from=…&to=…` (optional status), Finance by dates, Inventory by alert status or dates. GET `/inventory/movements` requires both dates and inventory access; it never returns notes or staff identity.
- Allowlisted intent matching, not arbitrary SQL. For opted-in businesses the model selects one or two applicable explanation keys; only server-authored text is displayed. No raw question, amounts, names, IDs or free-text notes in report prompts. The separate owner inventory mode removes movement notes and redacts email/long numbers from questions. Shared provider, atomic quota and content-free assistant usage. No business writes or autonomous actions.

## E06 · External stores

See [External stores v1](./EXTERNAL_STORES.md) for payloads, ownership, recovery and Woo limits. Owner-only GET/POST `/businesses/:businessId/external-stores` uses session, Origin, CSRF, membership and channels.manage. GET accepts independent eventPage and mappingPage (20 per page). POST uses strict action schemas. The only new CSRF exemptions are the exact signed POST paths `/api/v1/external/orders` and `/api/v1/webhooks/woocommerce`. A non-mutating Woo setup ping returns 204.

The external module normalizes provider-specific input, derives tenant from the authenticated connection and stores a unique normalized digest. Encryption uses AES-256-GCM with fresh nonces and tenant/provider/connection binding, plus the event digest for queued payloads. Custom bearer tokens are high entropy and stored as hashes. No secrets in overview, errors, audit or request URLs. The worker serializes by connection and calls the shared order creation primitive inside the event transaction. Only this internal path accepts validated external prices. No write-back or outbox.

## E07 · Order operations, finance rules and Messenger product links

Migration `0021_order_operations` (additive): `orders.courier_name`, `tracking_code`, `paid_at`, `refunded_at`, `UNIQUE (business_id, id)`, index `(business_id, payment_status, created_at)`; table `order_events` (status, payment and delivery changes with the acting user and an optional note; FK to `orders (business_id, id)` RESTRICT, actor SET NULL); `storefronts.cod_enabled` (default TRUE) and `cod_note`. Orders recorded before E07 show only their placement in the timeline and have no `paid_at`.

- **Lifecycle:** status rules are unchanged. Every change writes an `order_events` row and the existing audit entry; audit metadata carries from/to and the restock flag, never the note. Cancelling restocks every item. A return restocks only when `restock` is true: the API default keeps the pre-E07 behaviour, and the UI asks. Closing an order whose payment is `pending` or legacy `cod` sets payment `void`, with its own event.
- **Payments record facts; nothing moves money.** Allowed: `pending|cod → paid` (order not cancelled or returned), `pending|cod → void` and `paid → refunded` (order cancelled or returned only). `void` and `refunded` are final, and refunds are full only. Repeating the current state is a no-op; anything else is 409 `INVALID_PAYMENT_TRANSITION`. `paid_at` and `refunded_at` are set when recorded. Online payment stays disabled. No approved gateway was supplied, so there is no intent, callback or settlement code (see RUNBOOK).
- **Manual delivery:** PATCH `/orders/:id/delivery` (`orders.write`) stores the courier or rider and a tracking code (not for cancelled orders). Guest tracking returns `paymentStatus`, `delivery { courier, trackingCode }` and a status-only timeline (`status`, `at`), with no notes, staff names or internal IDs.
- **COD setting:** `codEnabled=false` makes checkout return 409 `PAYMENT_UNAVAILABLE`, checked both before and inside the order lock. The public store exposes `payment { cod { enabled, note }, online { enabled: false } }`. The checkout page shows the note, or a paused state when COD is off.
- **Orders list:** adds `paymentStatus` and `customerId` filters to the shared `orderFilter` (status, source, search, dates and scope already existed).
- **Customer history:** GET `/customers/:id/orders-summary` needs `orders.read`; the customer record itself needs `customers.read`. It returns counts, eligible value, paid value (shared eligible/paid rules), and the first and last order dates. The latest orders come from `/orders?customerId=`.
- **Analytics** (GET `/analytics?from&to`, default the last 30 Dhaka days, at most 366): reuses the E05 report queries.
  - Paid revenue counts only orders marked paid, so unpaid COD is never revenue. The legacy fields `revenue`, `orders`, `expenses` and `customers` remain, now under that rule.
  - Also returned: placed, eligible, order value, awaiting payment, refunded, cancelled, returned, by-source totals, buyers, top products, and `definitions` for every number.
  - Cost of goods and profit use historical `unit_cost` snapshots and are unavailable if any cost is missing. They are returned only with `finance.read`; viewers get `finance: null` and no cost or profit definitions.
  - Attribution is by the day the order was created.
- **Audit controls:** owner-only GET `/audit?resourceType&page` (`audit.read`), newest first, 50 per page, with safe metadata and the actor's name. Read-only. UI: Settings › Activity.
- **Messenger product links:** `buildContext` (Messenger drafts, auto-pilot and owner preview only; web chat is untouched) sets `hasStoreLink` on a product when all of these hold: the business has a published store, and the product is active, store-visible, has a slug and has stock above 0.
  - The model may return product refs in `links`. The server keeps only refs present in its own map, caps them at 3, and appends `Name: APP_ORIGIN/store/<store>/products/<product>`.
  - Any other URL in the draft is removed unless it appears verbatim in the owner's knowledge entries. Withheld drafts get no links.
  - Sending still goes through the existing human review or auto-pilot path, so the Meta messaging window, the `needsHuman` hand-over, quota and permissions are unchanged.
- **Demo fixtures:** `npm run demo:seed -w backend` (development only, needs `DEMO_PASSWORD`) creates Elora and Noksha through the real API, in-process. The data uses "(demo)" names, example.com emails, 010… phone numbers and generated illustrations.

## E08 · Security, performance and deployment readiness

Migration `0022_performance_indexes` (indexes only): orders `(business_id, created_at)`, products `(business_id, storefront_visible, status, storefront_published_at)` and `(business_id, created_at)`. Measurements are in RELEASE_CHECKLIST.md › 3.

- **Web host** (`backend/src/web/webHost.js`, off unless `WEB_DIST_DIR` is set):
  - Serves `frontend/dist` after the API routes, with an immutable cache for `/assets` and history fallback for every other GET outside `/api` and `/socket.io`. Paths with a file extension 404 instead of returning HTML.
  - HTML responses replace the API's deny-all CSP with `DOCUMENT_CSP` (`'self'` only; inline styles allowed).
  - `/store/*` gets escaped title, description, canonical and Open Graph tags from the same public service functions as the API, so hidden products and unpublished stores never leak.
  - Unknown stores return 404 with `noindex`; cart, checkout and order pages are `noindex`. A metadata lookup failure still serves the shell.
- **Owner records** (`backend/src/modules/records`): owners and managers only.
  - GET `/customer-accounts` and `/cancellations` (`accounts.read`), `/sold-products` (`finance.read`), `/defects` (`inventory.read`).
  - POST `/exports/:kind` (`data.export`) returns an `.xlsx` file: `accounts`, `customers`, `cancellations`, `products`, `sold-products`, `sales`, `defects`. The last three take `{ from, to }`.
  - `shared/xlsx.js` writes the files. Text cells are never formulas and phone numbers keep their leading zero.
  - A file over 50,000 rows is refused (409 `EXPORT_TOO_LARGE`), never shortened. Limit: 40 downloads per person per 15 minutes. Each one writes audit `data.exported` with the kind, dates and row count.
  - "Customer asked" means an approved cancellation request. Every other cancellation counts as the store's.
  - Defects come from returns with reason `damaged`, open return requests with that reason, and manual stock removals whose reason mentions damage. A return event names its items only in its note, so `defects.js` reads that text back; changing the note format in `applyReturn` means changing it there too.
- **Erasure:** capability `customers.erase` (owner only).
  - POST `/customers/:id/erase` with `{ confirm: 'ERASE' }`, in one transaction.
  - Clears the customer's contact fields; the name becomes `Erased customer #<id>`.
  - Clears each order's shipping snapshot and customer note, and the tracking hash and expiry.
  - Clears the payloads of linked external events and marks unprocessed ones ignored.
  - Writes audit `customer.erased` with counts only.
  - Returns 409 `CUSTOMER_HAS_OPEN_ORDERS` while an order is pending, confirmed, processing or shipped.
- **Retention:** `db/retention.js` runs from the hourly chat retention timer. Its statements are bounded (1,000 rows); it deletes before it clears text and keeps `updated_at` unchanged.
- **Search:** `shared/sql.js › containsPattern` escapes LIKE wildcards in every search.
- **Catalog:** the page query selects products before joining images.
- **Orders:** the list count skips the customer join unless searching.
- **Process:** `uncaughtException` and `unhandledRejection` log a fatal line, shut down gracefully and exit 1.
- **Production config** requires `MEDIA_LOCAL_DIR` (unless `MEDIA_STORAGE_DRIVER=database`, which keeps images in `media_blobs`; see [DEPLOY](../DEPLOY.md)) and `TRUST_PROXY_HOPS` ≥ 1, in addition to HTTPS and closed registration.
- **Frontend:**
  - `BusinessLayout` is lazy-loaded.
  - The store `main` is at least one screen tall, which fixes the footer layout shift.
  - Customer detail has the owner-only erase action.
  - The Integrations page shows the real AI provider state.
  - Web chat picks Bangla from Bengali letters only, so `৳` alone no longer switches the language.

## Commerce 2.2 · target model and boundaries (E00 audit, 2026-12-24)

These are planned contracts, not implemented yet. The audit evidence is in PROGRESS.md under "2.2 · E00".

- **Today (2.0):** one business has one storefront (`storefronts.business_id` is the PK) and its own Page channels. Orders, stock locks and customers are scoped to one business.
- **2.2:**
  - One owner has one **selling store**, which belongs to one business.
  - Several Facebook Pages link to that store as channels.
  - Products are sold through **listings**: a revocable grant on (source business, source SKU).
  - **Collections** group listings by category.
  - Stock stays in the source business. Nothing is copied.
- **Boundaries:**
  - A link or grant needs owner rights on both businesses, plus fresh proof that the user manages the Page. Owner ID alone is not enough.
  - A Page→store link needs the same proof.
  - Unrelated tenants must never see each other's listings, carts, customers or reports.
- **Orders:**
  - A mixed cart becomes one order.
  - Each line keeps its source business, SKU and a price snapshot.
  - Stock locks are taken in ascending (source business, SKU) order inside the existing single placement path (`orderPlacement.js`). There is no second path.
  - The first referring Page is recorded on the order.
- **Revoking** a link or grant hides the listing and stops new sales. Placed orders keep their snapshot lines, and source data is untouched.
- **Storefront visuals** follow `NexOps_Commerce_22/reference/e-commerce-website.html`. Its tokens win over DESIGN.md defaults:
  - Body font Plus Jakarta Sans, headings Fraunces, accents Caveat.
  - Primary `#B4471F`, accent `#E8A33D`.
  - Fonts are self-hosted, never loaded from Google Fonts.
  - Currency is ৳.
- **Migrations** start at 0023 and are forward-only. Existing businesses are never auto-linked, reassigned or migrated.

## Commerce 2.2 · E01 shared store (implemented, migration 0023)

- **Tables.**
  - `store_page_links`:
    - Keyed by store + channel.
    - At most one active store per Page, enforced by the unique generated column `active_channel_id`.
    - Has a public `ref_slug`.
    - Rights expire after 30 days (`PAGE_RIGHTS_TTL_DAYS`).
  - `store_listings`: keyed by store + source business + product. The listing grant for another business's SKU; for own SKUs, assignments only.
  - `collections`, `collection_listings`, `listing_page_promotions`: every child row carries the store business id and references (business_id, id).
  - `product_families` with `products.family_id`, `variant_options` and `variant_key`, unique per family.
- **Authorization.** `storefront/listingRules.js` holds the SQL rules for an effective grant and an effective link. Every public read and the public media route apply them. Write paths check owner rights on both businesses inside the transaction.
- **Public DTO additions.**
  - Store: `collections` and `pages[{ref, name, collection}]`.
  - Catalog item: `brand` and `variant`.
  - Product: `brand`, `options` and `family{name, optionNames, variants[]}`.
  - Filters: `?collection=` and `?ref=`.
  - Internal ids, cost and exact stock stay private.
- **Checkout.** Granted items are ordered like the store's own since E03 (the `orderable` flag is gone); see E03 below.
- **Capabilities.**
  - Page link changes and grants: `storefront.manage` (owner), plus owner of the other business.
  - Collections, variant groups, assignments, listing publishing and bulk actions: `products.write`.
  - Reads: `storefront.read`.

## Commerce 2.2 · E01B store editor (implemented, migration 0024)

- **Revisions.**
  - `storefront_revisions` rows are immutable. `storefronts.draft_revision_id` points at the editors' current draft and `published_revision_id` at the public version.
  - Save, restore and reset each insert a new row, so restoring never overwrites a version.
  - A save must name the current draft as `baseRevisionId`, or it gets 409 `STALE_DRAFT`.
  - Publish names the draft, re-checks references and moves the public pointer in one transaction. It never touches listings or grants.
- **Theme document.**
  - Defined in `storefront/theme.schema.js`: strict Zod with a schema version, and stable section and item IDs.
  - `theme` holds overrides only; anything unset falls back to the NOVARA preset.
  - Catalog data is referenced by ID only (products, listings, collections, Page links, media) and checked against the store's own rights on every write. Prices are never copied into the document.
  - Products that are hidden, archived or revoked are dropped when the store renders.
- **Rendering.**
  - `buildStoreDto` adds a resolved `theme`, which is null until a theme is published, so existing stores keep their look.
  - The editor preview (`POST /editor/preview`) returns the same DTO. It is shown in a same-origin iframe (`/store-preview/:businessId`), fed by postMessage tagged `nexops-store-editor`.
- **Capabilities.**
  - `storefront.edit` (manager, owner): save, preview, restore, reset.
  - `storefront.publish` (owner): publish.
  - `storefront.read`: the editor and version history.
- **Caching.**
  - The public store responds with `public, no-cache` and an ETag, so a publish shows up on the next request.
  - Public media serves an uploaded image only while the published revision uses it, through `storefront_revision_media`.

## Commerce 2.2 · E01C customer accounts (implemented, migration 0025)

- **Identity.**
  - `customer_accounts` is keyed by store business + normalized email.
  - It is separate from staff `users` and CRM `customers`.
  - One account covers the whole shop: Page links (`?ref=`) never change which account is used, and disconnecting a Page does not touch accounts.
  - Nothing links accounts to past orders. E03 adds account ownership to new orders.
- **Sessions.**
  - The cookie is `nexops_shopper` (`__Secure-` prefix over https). It holds an opaque token whose SHA-256 hash is in `customer_sessions`.
  - Its Path is `/api/v1/storefronts/<slug>`, so it never reaches staff routes or other stores.
  - Each request checks Postgres: not revoked, not expired, idle limit not passed, account active, and session store equals the slug's store.
- **Routes.**
  - `modules/storeAccounts`: public sign-in, registration, recovery and verification routes, plus `access: 'customer'` routes for profile, password, email and addresses.
  - `registerRoutes` refuses customer routes outside `/storefronts/:slug/account/`.
- **Tokens.**
  - `customer_tokens` covers three purposes: `verify_email`, `reset_password` and `change_email` (with `new_email`).
  - Issuing a token retires older unused tokens of the same purpose.
  - Using one locks the row (`FOR UPDATE`), so concurrent uses yield one success.
- **Mail.**
  - `shared/mail/mailer.js` provides the transport.
  - Messages are sent after commit. Failures are logged without content, and recovery mail is not awaited, so timing does not reveal accounts.
- **Client.** `apiRequest` never refreshes the staff session for `/storefronts/...` 401s. `AccountProvider` re-checks the session on a localStorage signal and when the tab becomes visible.

## Commerce 2.2 · E02 premium storefront and shopping (implemented, migration 0026)

- **NOVARA port.**
  - Existing `/store/:slug/*` React routes and the `StoreFrame`/`ThemeSections` theme renderer remain the source of truth.
  - Fraunces, Plus Jakarta Sans and Caveat are imported through `@fontsource`; Hind Siliguri remains the Bangla fallback. Fonts are self-hosted by Vite, not fetched from Google Fonts.
  - Catalog/search, grid/list, related/recently viewed, wishlist and cart UI stay store tenant scoped and public data stays price/stock live.
- **Shopping persistence.**
  - `customer_carts` and `customer_wishlists` store only per-store account ownership, public product slug and cart quantity.
  - Guest state remains in per-store localStorage keys. On login/register, one merge request unions SKU lines and de-duplicates wishlist slugs.
  - Later signed-in changes replace the account's current cart/wishlist snapshot. Every read is reconciled by live catalog lookup in the browser.
- **Explicitly deferred.**
  - Sale/review/newsletter sections remain hidden.
  - Checkout stays a COD shell until E03.
  - AI remains advisory and provider testing is not part of E02.

## Commerce 2.2 · E02B promotions, community and content (implemented, migration 0027)

- **Promotions** (`modules/promotions/`): `engine.js` is pure and exact (BigInt cents, basis points). One coupon per quote. Automatic offers apply without a code. The quote takes the better of the best single exclusive offer or all stackable offers in priority order (tie: stackable). A line counts once per promotion however many collections, categories or Page links it matches. Percentages round half-up once on the eligible total, are capped, then split by largest remainder. Schedules are entered in a named time zone and stored in UTC.
- **Redemption** arrived with E03 (below). Staff can still test drafts and active offers with `POST …/storefront/promotions/preview`; it writes nothing.
- **Currency:** one settlement currency per store (`businesses.currency`, BDT by default). No conversion exists; other currencies need a rate source and freshness checks first.
- **Verified reviews:** one per delivered `order_items` row. The proof is the order's unexpired tracking token, never a name, phone or email. Tied to the purchased SKU `(source_business_id, product_id)`. The source comes from the order line, so shared items can be reviewed too since E03.
- **Moderation:** reviews, questions and content are private until staff publish. Owners and managers moderate (`products.write`); publishing or changing a published page needs `storefront.publish`. Buyer text cannot be edited, only published, hidden or answered.
- **Contact form** writes `contact_messages`, shown in Unified Inbox → Contact form (`inbox.read`). It is not a web chat: replies go by email outside NexOps.
- **Newsletter:** double opt-in; token hashes only; the same answer for new, pending and subscribed addresses; confirm and unsubscribe need a button press. Only counts are shown to staff. No campaign sender exists. A future sender must issue a fresh unsubscribe token per message (only hashes are stored).
- **Abuse controls:** per-IP limits, a honeypot, no links in questions or reviews, and at most 500 unmoderated posts or unread messages per store.
- **Privacy and retention:** erasing a customer deletes their reviews. Contact messages are deleted after 365 days, unconfirmed sign-ups after 7.

## Commerce 2.2 · E03 checkout, orders and returns (implemented, migration 0028)

- **One placement path.** `operations/orderPlacement.js` `placeOrder` serves the store, staff and external orders. A guest is an explicit actor without a user ID. Store callers add hooks: `beforeLock`, `authorizeSource`, `checkProduct`, `price` and `afterInsert`.
- **One order per cart.** The selling store owns the order, the receipt, the customer and the single delivery fee. Each line snapshots its options, price, unit cost, discount share, `source_business_id` and `listing_id`.
- **Lock order.** Store, delivery option, grants, promotions by id, customer, then products by (stock-owning business, SKU). Cancelling locks the order, then redemptions, then products. All in one transaction; any failure rolls back every line.
- **Stock** (`operations/stockLedger.js`) is debited once, at placement. A cancellation restores what was not returned yet. A return restores only what staff say can be sold again. Movements point at the order line, so returns still reach the right business after a grant or a Page is removed.
- **Returns.** `POST …/orders/:id/returns` takes each line's total returned so far, so a repeat changes nothing. The order total and payment do not change; staff settle money outside NexOps.
- **Idempotency.** One request key per submission. The hash covers account, items, option, code, contact, address, note and total. Same key and content replays the order; different content is a conflict. The Page referral is not part of the hash.
- **Quote.** The browser sends slugs, quantities, option and code; the server returns prices, offers and the total. An order whose expected total differs gets 409 with a fresh quote.
- **Delivery kinds:** `standard`, `express`, `pickup`. The store's free-delivery threshold covers `standard` only.
- **Redemption.** Promotions are locked and uses counted inside the transaction, then written to `promotion_redemptions`. Cancelling gives the use back; a return does not. Offers with a per-customer limit need a signed-in customer.
- **Who sees an order.** `orders.customer_account_id`, set from the store session, decides My orders. A phone or email match only links the staff-side customer record. A dead session is refused (401), never silently turned into a guest order.
- **Guest tracking.** Random token, stored hashed, with expiry; sent in a request body and kept in the URL fragment.
- **Closed stores.** Routes marked `formerStore` (session, sign-in, sign-out, own orders) also answer for a store that was published once. Everything else stays 404.
- **Supplying business.** `GET/PATCH …/fulfillment` shows its own lines and lets staff mark them packed: no buyer, price or other line.
- **Attribution.** The first valid `?ref=` of a tab session is stored in `sessionStorage` and checked again by the server. It is a marketing label, separate from where stock came from.
- **Realtime.** After commit, `orders:updated` with ids only goes to the store and supplying businesses. The Orders page also reloads on focus.
- **Client.** `CheckoutPage` keeps the step in `?step=`. Buy now is `?buy=<slug>&qty=n` and never touches the cart.

## Commerce 2.2 · E04 store assistant and Page AI scope (implemented, migration 0029)

Extends "Website customer chat (E04)" above.

- **Whose chat it is.** A guest chat opens by its token. A chat started while signed in belongs to the account and never hands out a token: the client sends `{ account: true }` and the server resolves the account from the store session on every request. Signed out means 401, so nothing stays readable after sign-out. The widget restarts from the server whenever the shopper changes.
- **Saving a guest chat** needs a press on "Save to my account" (`POST /storefronts/:slug/chat/attach`). It retires the token. Without consent the chat stays separate. The current account chat is the one linked last; deleting removes all of that account's saved chats, and deleting the account cascades.
- **Order questions** are recognised on the server (`orderQuestion`, English, Bangla and Banglish patterns) and answered from the database, not by the provider. Only orders with the current `customer_account_id` are shown. Another customer's number and a made-up number get the same answer. Messages store order numbers only; status is read live for the account asking now. Order numbers are redacted before chat history goes to the provider.
- **Sources.** Messages keep page keys; links to policy and FAQ pages are resolved at display time, so an unpublished page drops out.
- **Page AI scope.** For a Page that promotes a store, Messenger suggestions and autopilot use the public product data of the items promoted on that Page, with `?ref=` links. The owner can widen it to the whole store (`store_page_links.ai_whole_store`). With no store link, or nothing promoted, the AI uses the products of the Page's own business, as before.
- **Knowledge per Page.** `ai_knowledge.channel_id` limits an answer to one Page; NULL serves every Page and the website. Page-only answers never reach the website or another Page. Conversations are never shared across Pages.
- **No authority.** Neither assistant can place, change, cancel or refund an order, or publish a theme.

## Commerce 2.2 · E05 copilot reports (implemented, migration 0030)

Extends "E05 · Business copilot" above; the same routes, provider, quota and privacy rules apply.

- **New topics.** Sources (`channels`), payments, discounts and returns need `orders.read`; variant sell-through needs `inventory.read`. The first matching topic is answered, but the role must hold the capability of every topic the question mentions, so "revenue by Page" is refused to an agent.
- **Revenue once.** An order has one source and at most one Page link, so the source rows add up to the order value. Category lines are the same sales by item (after item discounts, without delivery, using the product's current category) and are labelled as not additive. A supplying business never reports another store's order as its own sale.
- **Paid, owed, refunded.** Order scopes `unpaid` and `cod_due` are eligible orders not marked paid (`cod_due`: payment method COD). Refunded orders are in neither group.
- **Discounts.** The total is the stored order discount. Offer rows come from `promotion_redemptions` of eligible orders; the remainder is staff discount. Waived delivery is separate because it is not in the order discount.
- **Sell-through** = units sold and not returned ÷ (those units + stock now). The stock owner sees sales through every store; a store selling supplied variants sees its own sales but not the supplier's stock.
- **Returns.** `order_events.return_reason` and `returned_units` are written with the return. The total comes from the order lines, so anything without a reason is shown as "Not recorded". Notes are never read.
- **Restricted costs.** COGS and profit are null with `costGap: 'restricted'` when a paid line is supplied by a business in which the user has no `finance.read`. Analytics uses the same query. `costGap` can also be `missing` or `currency`.
- **Alerts** (GET only) are SQL counts over all open orders and current stock, separate from AI commentary. Each opens the list it counted.
- **Links.** Orders accepts `scope` (`eligible`, `paid`, `unpaid`, `cod_due`, `discounted`, `returned`), `referral` (link ID or `none`), `promotionId`, `productId` and `returnReason`. Reports and Orders share these filters, so the numbers match.
- **Drafts.** The copilot writes nothing and prepares no changes; it links to the screens where staff make them.

## Commerce 2.2 · E06 connected websites (implemented, migration 0031)

Builds on "E06 · External stores" above; payloads and limits are in [External stores v1](./EXTERNAL_STORES.md).

- **Mapping:** (connection, remote product, remote variant) points to exactly one local SKU. A line with a variant never falls back to its parent product's mapping. Nothing is matched by name or silently; the owner confirms each match, and new products import as drafts with zero stock.
- **Shared stock:** a mapping may point to an item another business of the same owner currently shares through `store_listings`. `source_business_id` names the stock owner. The grant is locked and checked again on every import; if it has ended, the order fails with `GRANT_ENDED`, changes no stock and can be replayed.
- **Conflicts** carry a reason: already mapped, SKU used, SKU differs in case, archived, ambiguous, unknown SKU, duplicate.
- **Reconciliation:** the `sweep` action fetches WooCommerce orders modified in the last 7 days, 20 per press, into the same inbox and digest as webhooks, so an order already received is not imported again.
- **Boundaries:** inbound only; no outbound product, stock or order sync. Imported orders never open or link a customer account, and external customers' passwords are never read. A Page referral on an order does not trigger an import. Shopify has no adapter and is shown as not connected.

## Commerce 2.2 · E07 orders after the sale (implemented, migration 0032)

- **Requests.** A signed-in customer asks to cancel (before shipping) or to return units (after delivery, within `storefronts.return_window_days`; 0 = off). One unfinished request per order (`uq_order_requests_active`), five in total. Asking changes nothing but the request and the audit log. Shipping, cancelling or fully returning an order closes a request it overtakes.
- **Stock moves once.** Approving a cancellation runs the normal cancel path; a return changes stock only when staff record the items as received, through the normal return path, to the SKU's stock owner. While a return is approved, the manual "Record returned items" is refused (`RETURN_REQUEST_APPROVED`), so the same units cannot be counted twice. The order row lock comes first in every path.
- **Money is separate.** `orders.refunded_amount` is what staff recorded as given back. A part refund needs a paid, open order and is sent as the total so far, so repeating it records nothing. Paid revenue is net of it. Nothing moves money; there is no payment gateway and no saved card.
- **Order emails.** `order_notifications` is written in the transaction of its event; (order, event) is unique. A worker in the API process claims rows with `SKIP LOCKED` and a 120 s lease, tries five times (1 min to 2 h apart), and gives up on news older than two days. It sends only to the confirmed address of the account that ordered, if the customer wants that kind of email. Delivery is at least once with a stable message id. Rows hold no address or text and are deleted 90 days after they finish. With `MAIL_TRANSPORT=disabled` they are marked skipped.
- **Reorder** returns today's addresses and available quantities only; the cart asks for a fresh quote.
- **Receipt** is the account order page with print styles. It also works after the store closes.
- **Order filters** share the report filters: Page link (also disconnected ones), category, fulfillment, delivery type, open request, and scope `refunded`.
- **Messenger collection links.** The AI may refer to `collection:<slug>` only for a visible collection with something in stock, in the store that Page promotes. A Page limited to chosen items offers only its own default collection. The server builds the link; the Meta reply window and human fallback are unchanged. Web chat does not use these references.
- **Cart saves** of one account are queued on the account row; parallel saves used to deadlock and answer 500.

## Commerce 2.2 · E08 privacy, performance and release checks (no migration)

- **Account deletion** (`POST /storefronts/:slug/account/delete`, access `customer`) needs the password and `DELETE`. It also works for a closed store and is never blocked by open orders. In one transaction it detaches orders, requests and redemptions, renames reviews to "Former customer", and removes sessions, tokens, addresses, basket, wishlist and saved chats. Checkout answers `SIGN_IN_REQUIRED` if the account disappears during an order.
- **Owner erasure** locks the customer first, so an order cannot slip in between. It closes linked accounts that ordered only as that customer, and deletes contact messages and the newsletter entry with the same email.
- **Email links** carry their token after `#`. A password reset or change retires unused email-change links.
- **Log errors** go through `serializeError` (`shared/logger.js`): database errors keep code, number and stack, never the SQL or its message.
- **Catalog query.** Own and shared items are two halves of a UNION. Each half is ordered and limited to `page × pageSize` before the merge, with the same tie-breakers, so pages have no gaps or repeats.
- **Assets.** With `WEB_DIST_DIR`, `/assets/*.js` and `.css` are compressed once per encoding and kept in memory. Only names found at startup are served this way.
- **Startup** logs an error when migrations are pending (`countPendingMigrations`) and a warning when email is off in production.
- **Store fonts** are listed once in `features/store/fonts.js`, for the live store and the editor's preview. The preset's title font is Fraunces.
- **Accessibility audit:** `audit()` in `tests/e2e/helpers.js` runs in every 2.2 screenshot step.
