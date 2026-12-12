# API contract

Base path: **`/api/v1`**. JSON only. Every response carries an `X-Request-Id` header, a server-generated UUID. Client-supplied request IDs are ignored.

## Conventions

- Plural resource nouns and explicit HTTP methods (`GET`, `POST`, `PATCH`, `PUT`, `DELETE`).
- Business routes are tenant-scoped: `/api/v1/businesses/:businessId/<resource>`. The tenant always comes from the route and is verified server-side on every request (active session → active membership in an active business → role capability). It is never read from the request body.
- Every route is declared in the route registry (`backend/src/routing/registerRoutes.js`) with an access level: `public` (explicit allowlist below), `authenticated` or `business` (needs a declared capability). Anything not declared is unreachable.
- Browser requests that change state (`POST`, `PUT`, `PATCH`, `DELETE`) under `/api` must carry an `Origin` header equal to `APP_ORIGIN` and an `X-CSRF-Token` header (from `GET /auth/csrf`, login or register). This also applies to login, register, refresh and logout. The only exception is the Meta webhook, which authenticates POST requests with Meta's HMAC signature.
- Auth is cookie-based (HttpOnly). No token ever appears in a response body, URL or `localStorage`. Send requests with `credentials: 'include'` (the frontend's `apiClient` does this).
- Request bodies: `application/json`, at most 100 KB, except the signed Meta webhook body (at most 1 MiB). Bodies are validated with strict schemas as features are added.
- Rate limit: 300 requests per minute per IP across `/api` (baseline). Sensitive routes get stricter limits. Responses include `RateLimit` / `RateLimit-Policy` headers.

## Error envelope

Every error response has this shape:

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "The requested resource was not found.",
    "requestId": "9b2f…",
    "details": {}
  }
}
```

`details` is optional and only appears for safe, client-relevant data, such as validation issues. Unexpected failures always return `500 INTERNAL_ERROR` with a generic message. Stack traces, SQL and internal messages are logged server-side and never returned.

| Status | Code                          | When                                                                                                                         |
| ------ | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 400    | `INVALID_JSON`                | Malformed JSON body                                                                                                          |
| 400    | `VALIDATION_FAILED`           | Body/params/query fail the strict schema. `details.issues`: `[{location, path, message}]`; submitted values are never echoed |
| 400    | `INVALID_CURRENT_PASSWORD`    | Change password: current password is wrong                                                                                   |
| 401    | `UNAUTHENTICATED`             | Missing, invalid or expired access token, or the session is revoked/expired. Refresh failure also clears the cookies         |
| 401    | `INVALID_CREDENTIALS`         | Login failed. Same message whether the email exists or not                                                                   |
| 403    | `ORIGIN_NOT_ALLOWED`          | Unsafe method with a missing or foreign `Origin`                                                                             |
| 403    | `CSRF_INVALID`                | Unsafe method with a missing or invalid `X-CSRF-Token`                                                                       |
| 403    | `FORBIDDEN`                   | Member of the business, but the role lacks the capability                                                                    |
| 403    | `REGISTRATION_CLOSED`         | `REGISTRATION_MODE=closed` (required in production for now)                                                                  |
| 404    | `NOT_FOUND`                   | Unknown route, or a business/resource the user is not an active member of (does not reveal existence)                        |
| 409    | `ALREADY_MEMBER`              | Invite or accept for an existing active member                                                                               |
| 409    | `INVITATION_PENDING`          | A pending invitation already exists for this address in the business                                                         |
| 409    | `OWNER_PROTECTED`             | Attempted owner demotion or removal                                                                                          |
| 409    | `EMAIL_TAKEN`                 | Register with an email that already has an account                                                                           |
| 409    | `REFRESH_CONFLICT`            | A just-rotated refresh token was replayed within 30 s (parallel tabs). Nothing changes; retry the original request           |
| 413    | `PAYLOAD_TOO_LARGE`           | Body over the applicable route limit (100 KB normally; 1 MiB for Meta webhooks)                                              |
| 415    | `UNSUPPORTED_ENCODING`        | Unsupported body encoding/charset                                                                                            |
| 429    | `RATE_LIMITED`                | Rate limit exceeded (baseline or a route limit below)                                                                        |
| 400    | `WEBHOOK_INVALID_PAYLOAD`     | Signed Meta body is malformed or outside the supported batch shape                                                           |
| 401    | `WEBHOOK_SIGNATURE_INVALID`   | Meta POST signature is absent or invalid                                                                                     |
| 403    | `WEBHOOK_VERIFICATION_FAILED` | Meta GET verification mode, token or challenge is invalid                                                                    |
| 503    | `WEBHOOK_NOT_CONFIGURED`      | Meta app secret or webhook verify token is not configured                                                                    |
| 500    | `INTERNAL_ERROR`              | Any unexpected error (sanitized)                                                                                             |

## Routes

### Public allowlist

Only these routes are reachable without authentication. Any addition must be deliberate and documented here.

| Method | Path                   | Response                                                   | Notes                                                                                                                         |
| ------ | ---------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/v1/health`       | `200 {"status":"ok"}`                                      | Liveness only. `Cache-Control: no-store`. Reveals no version, environment or dependency details.                              |
| GET    | `/api/v1/health/ready` | `200 {"status":"ready"}` or `503 {"status":"unavailable"}` | Readiness: `SELECT 1` within 2 s. `Cache-Control: no-store`. The failure reason is logged (driver code only), never returned. |

| GET | `/api/v1/auth/csrf` | `200 {"csrfToken"}` | Issues (or re-reads) the CSRF token and its HttpOnly key cookie. `Cache-Control: no-store`. |
| POST | `/api/v1/auth/register` | `201 {"user","csrfToken"}` | Body `{name, email, password}`. Signs the user in. 10/hour per IP. `403 REGISTRATION_CLOSED` when closed. |
| POST | `/api/v1/auth/login` | `200 {"user","csrfToken"}` | Body `{email, password}`. 20 per 15 min per IP, and 5 failures per 15 min per email. Rotates the CSRF token. |
| POST | `/api/v1/auth/refresh` | `204` | Empty body. Uses the refresh cookie (path `/api/v1/auth`), rotates it and issues a new access cookie. 60 per 15 min per IP. |
| GET | `/api/v1/webhooks/meta` | `200` challenge, `403` or `503` | Meta verification only; exact `hub.mode=subscribe` and configured `hub.verify_token` required. |
| POST | `/api/v1/webhooks/meta` | `200 EVENT_RECEIVED`, `400`, `401` or `503` | Meta event only; validates `X-Hub-Signature-256` against the exact raw body, then acknowledges after durable enqueue. |

Password policy (register and change): 10+ characters, at most 72 UTF-8 bytes (longer is rejected, never truncated), not blank and not a common password. Emails are trimmed and lower-cased.

### Meta webhooks and inbox updates

Configure `META_APP_SECRET` and a separate random `META_WEBHOOK_VERIFY_TOKEN` (32+ random bytes encoded as base64url) in `backend/.env`. The callback is `/api/v1/webhooks/meta`; Meta requires a stable HTTPS URL. The server verifies the GET challenge and HMAC-SHA256 POST signature before parsing any event. The raw body is bounded to 1 MiB and is never logged or stored as a whole.

Only supported text-message and echo events for currently connected Page IDs are durably queued. A deterministic Page/message key deduplicates Meta retries; unknown or disconnected Pages are acknowledged without creating tenant rows. A restart-safe worker processes bounded batches, retries failures up to eight times with backoff, rechecks channel status, and clears message/contact details from queue rows after completion. Message and echo events deduplicate by provider message ID; delivery/read notifications are ignored rather than inserted as separate messages. Attachments and other event types are currently ignored. Page subscriptions are created by the owner OAuth flow (Phase 07B).

Contact names: webhook events carry only the sender's Page-scoped ID. After an inbound message is stored and `inbox:updated` is emitted, the worker asks the User Profile API for `first_name,last_name` with the Page token, at most once per contact per 7 days (`channel_contacts.profile_checked_at`), and emits a second `inbox:updated` if the name changed. If Meta refuses or returns an empty profile (Business Asset User Profile Access not granted, profile unavailable), the contact keeps the name "Messenger user". No picture, locale, gender or timezone is requested.

Delivery status: a successful Send API response is stored as `accepted` ("API accepted; delivery unconfirmed" in the UI). Delivery and read receipts (`message_deliveries`, `message_reads`) are not subscribed or processed, so no message is ever marked delivered.

The Inbox opens an authenticated Socket.IO connection using the existing access cookie. A business room requires an active session, active membership and `inbox.read`; sessions and room membership are revalidated every 30 seconds. `inbox:updated` contains identifiers only. The client reloads message/conversation data from REST on connect, reconnect and updates; REST remains authoritative. Socket.IO is proxied through `/socket.io` in local Vite development and requires WebSocket upgrade support in a deployment proxy.

### Authenticated routes

Require a valid access cookie **and** an active, unexpired session in MySQL.

| Method | Path                           | Response       | Notes                                                                                                                          |
| ------ | ------------------------------ | -------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| GET    | `/api/v1/auth/me`              | `200 {"user"}` | `user`: `{id, name, email}`.                                                                                                   |
| POST   | `/api/v1/auth/logout`          | `204`          | Revokes this session and clears the cookies.                                                                                   |
| POST   | `/api/v1/auth/logout-all`      | `204`          | Revokes every session of the user.                                                                                             |
| POST   | `/api/v1/auth/change-password` | `200 {"user"}` | Body `{currentPassword, newPassword}`. 5 per 15 min per user. Revokes all sessions, then signs this browser in with a new one. |

### Business routes

All paths below are relative to `/api/v1`. Writes require Origin and CSRF. IDs are decimal strings.

| Method and path                                          | Access           | Result                                                  |
| -------------------------------------------------------- | ---------------- | ------------------------------------------------------- |
| GET /businesses                                          | Signed in        | 200, caller's businesses and roles                      |
| POST /businesses                                         | Signed in        | 201, business with caller as owner                      |
| GET /businesses/:businessId                              | Active member    | 200, business profile and role                          |
| PATCH /businesses/:businessId                            | Owner            | 200, updated business                                   |
| GET /businesses/:businessId/overview                     | Active member    | 200, business, available counts and unavailable metrics |
| GET /businesses/:businessId/members                      | Owner or manager | 200, members and role-filtered invitations              |
| POST /businesses/:businessId/members                     | Owner            | 201, pending invitation for the supplied email and role |
| PATCH /businesses/:businessId/members/:userId            | Owner            | 200, member with updated role                           |
| DELETE /businesses/:businessId/members/:userId           | Owner            | 204, membership revoked                                 |
| DELETE /businesses/:businessId/invitations/:invitationId | Owner            | 204, invitation revoked                                 |
| GET /invitations                                         | Signed in        | 200, pending invitations matching the account email     |
| POST /invitations/:invitationId/accept                   | Matching account | 200, joined business                                    |
| POST /invitations/:invitationId/decline                  | Matching account | 204, invitation closed                                  |
| GET /businesses/:businessId/products                     | Product reader   | 200, tenant products                                    |
| POST /businesses/:businessId/products                    | Manager/owner    | 201, created product                                    |
| GET/PATCH /businesses/:businessId/products/:id           | Product access   | 200, product or updated product                         |
| GET /businesses/:businessId/inventory                    | Manager/owner    | 200, tenant stock levels                                |
| POST /businesses/:businessId/inventory/adjustments       | Manager/owner    | 201, audited stock adjustment                           |
| GET/POST /businesses/:businessId/customers               | Customer access  | 200 list or 201 customer                                |
| GET/PATCH /businesses/:businessId/customers/:id          | Customer access  | 200, customer or updated customer                       |
| GET/POST /businesses/:businessId/orders                  | Order access     | 200 list or 201 exact-total order                       |
| GET /businesses/:businessId/orders/:id                   | Order reader     | 200, order and line items                               |
| PATCH /businesses/:businessId/orders/:id/status          | Manager/owner    | 200, validated status transition                        |
| PATCH /businesses/:businessId/orders/:id/payment-status  | Manager/owner    | 200, manually recorded payment status                   |
| GET/POST /businesses/:businessId/expenses                | Finance access   | 200 list or 201 expense                                 |
| PATCH/DELETE /businesses/:businessId/expenses/:id        | Manager/owner    | 200 updated or 204 deleted expense                      |
| GET /businesses/:businessId/analytics                    | Analytics reader | 200, real revenue, expense, order and product totals    |

Create requires `name`. Optional profile fields are `category`, `description`, `contactEmail` and `phone`. PATCH accepts the same fields and requires at least one change field. Invite accepts `{email, role}`, and role change accepts `{role}`. Grantable roles are manager, agent and viewer.

Missing membership returns 404. Insufficient capability returns 403. Conflicts are listed in the error table above.

### Facebook Messenger inbox

The Page connection is provisioned locally by an active business owner; Page tokens are encrypted at rest and never returned by the API. Configure `META_TEST_PAGE_ID`, `META_TEST_PAGE_ACCESS_TOKEN`, and `CHANNEL_TOKEN_ENCRYPTION_KEY` in `backend/.env` (the equal `TOKEN_ENCRYPTION_KEY` alias is also accepted). `META_GRAPH_API_VERSION` defaults to `v27.0`. From the repository root, run:

```powershell
npm run messenger:connect -w backend -- --business-id <business-id> --owner-email <owner-account-email>
```

The command is disabled in production, verifies the Page token's `/me` identity, checks active owner membership in MySQL, and encrypts the credential before saving it. The Page may be connected to only one active workspace. Disconnecting clears the saved credential and stops future syncs but preserves historical inbox records; revoke the Page token separately in Meta if needed.

| Method and path                                                       | Capability        | Result                                                                                                      |
| --------------------------------------------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------- |
| GET `/businesses/:businessId/channels`                                | `channels.read`   | 200, connection readiness and channels with status; never credentials                                       |
| POST `/businesses/:businessId/channels/:channelId/sync`               | `inbox.manage`    | 200, imported conversation/message counts; manual sync only, limited to 10 attempts per user per 15 minutes |
| DELETE `/businesses/:businessId/channels/:channelId`                  | `channels.manage` | 204, local disconnect                                                                                       |
| GET `/businesses/:businessId/conversations?status=all&search=<text>`  | `inbox.read`      | 200, latest conversations, unread counts, unresolved ambiguous-send flag and bounded search                 |
| GET `/businesses/:businessId/conversations/:conversationId/messages`  | `inbox.read`      | 200, up to 100 messages; marks inbound messages read                                                        |
| POST `/businesses/:businessId/conversations/:conversationId/messages` | `inbox.reply`     | 201, human-submitted text and API acceptance status                                                         |
| PATCH `/businesses/:businessId/conversations/:conversationId/status`  | `inbox.manage`    | 200, status `open`, `pending` or `resolved`                                                                 |

Sync is explicitly initiated and bounded: at most four conversation pages and two message pages per conversation, with idempotent provider-ID upserts. Only the stored Page/contact mapping supplies the recipient; callers cannot specify arbitrary Page or recipient IDs. Replies are plain text (1–2,000 characters), use a UUID `clientRequestId`, and are allowed only within 24 hours of the latest inbound customer message. The backend does not send automatically or retry sends. If the provider result is ambiguous, the message is recorded `unknown`; check the conversation in Meta before explicitly allowing another reply. `accepted` means Meta accepted the API request, not confirmed device delivery.

Messenger-specific errors include `MESSENGER_NOT_CONFIGURED` / `CHANNEL_CREDENTIAL_INVALID` (503), `CHANNEL_NOT_CONNECTED` / `MESSAGING_WINDOW_CLOSED` (409), `META_AUTH_FAILED` / `META_REQUEST_FAILED` (502), `META_UNAVAILABLE` (503), and `MESSAGE_DELIVERY_UNKNOWN` (502). Provider response bodies and access tokens are not returned.

### Owner self-service Facebook login (Phase 07B)

Enabled when `META_OAUTH_REDIRECT_URI` is set in `backend/.env`. The server refuses to start unless it is exactly `APP_ORIGIN` + `/oauth/meta/callback` and `META_APP_ID`, `META_APP_SECRET` and the token encryption key are also set. The same URL must be listed under Valid OAuth Redirect URIs in the Meta app. `META_LOGIN_CONFIG_ID` (optional) sends a Facebook Login for Business configuration instead of `scope`. PKCE is not used: Meta documents the code exchange only with the app secret, which never leaves the server.

| Method and path                                                  | Access                    | Result                                                                                                                                |
| ---------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| POST `/businesses/:businessId/channels/meta/oauth`               | `channels.manage` (owner) | 201 `{authorizationUrl, expiresAt}`. Stores a one-time state hash bound to business, user and session; 10 minutes. 10 per 15 min.     |
| POST `/oauth/meta/callback`                                      | Signed in (same session)  | 200 `{outcome, businessId, …}`. Body `{state, code}` or `{state, error, errorReason?, errorDescription?}`. 20 per 15 min.             |
| POST `/businesses/:businessId/channels/meta/oauth/:flowId/pages` | `channels.manage` (owner) | 201 `{channel}` with `webhookSubscribed`. Body `{pageId}`, which must be one of the Pages Meta returned for this flow. 20 per 15 min. |

Flow: the owner presses **Connect with Facebook** (Integrations or the empty Inbox). The browser goes to Facebook's dialog and returns to the frontend route `/oauth/meta/callback`, which removes `code` and `state` from the address bar and relays them once to the API with CSRF. The server claims the state (once, and only for the user and session that started it, before it expires), rechecks active ownership, and exchanges the code server-side. It then exchanges for a long-lived user token, so the derived Page tokens do not expire, and checks `/me/permissions`. Finally it lists `/me/accounts` Pages with the `MESSAGING` task. The Page list, with Page tokens, is stored AES-256-GCM encrypted (bound to the flow) for 10 minutes. The response carries only Page IDs, names and whether each Page is free, already here, or connected elsewhere. Selecting a Page stores its token encrypted on the channel, scrubs the flow, and then (after the commit) subscribes the Page to `messages,message_echoes` webhooks. The user token is never stored.

Requested permissions: `pages_show_list`, `pages_messaging`, `pages_manage_metadata`, `pages_read_engagement`. Callback outcomes: `authorized` (with `flowId`, `expiresAt`, `pages`), `declined` (the owner cancelled), `permissions_missing` (with `missingPermissions`), `no_pages`. Errors: `OAUTH_STATE_INVALID` / `OAUTH_STATE_EXPIRED` / `PAGE_NOT_AUTHORIZED` (400), `FORBIDDEN` (403, no longer owner), `OAUTH_FLOW_CLOSED` / `PAGE_ALREADY_CONNECTED` (409), `META_OAUTH_FAILED` (502), `META_UNAVAILABLE` / `META_OAUTH_NOT_CONFIGURED` (503). `GET /channels` now also returns `oauthAvailable` and each channel's `webhookSubscribed`.

Disconnect (`DELETE /channels/:channelId`) first removes the webhook subscription with the Page token when this app created one (best effort; the result is audited), then erases the credential. Token expiry or revocation shows up as Meta error 190: the channel becomes `invalid`, and the owner reconnects through the same flow. Retention and deletion are in `docs/META_APP_REVIEW.md`.

### AI reply suggestions (Phase 08)

Cloud inference through a server-side adapter. Only `AI_PROVIDER=groq` exists, with its HTTPS base URL fixed in code (`https://api.groq.com/openai/v1/`); there is no configurable base URL and no fallback model. `AI_MODEL` has no default and must be checked with `npm run ai:models -w backend`. Every route is under `/api/v1/businesses/:businessId`.

| Method         | Path                                           | Capability                           | Notes                                                                                                                                                                                                                        |
| -------------- | ---------------------------------------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET            | `/ai/settings`                                 | `ai.suggest` (owner, manager, agent) | `{settings: {enabled, tone, replyLanguage, disclosureAccepted}, provider: {available, name, model}}`. Never returns the key.                                                                                                 |
| PATCH          | `/ai/settings`                                 | `ai.configure` (owner)               | Any of `enabled`, `tone` (`friendly`/`formal`), `replyLanguage` (`match`/`bn`/`en`), `acceptDisclosure: true`. Enabling before the data-sharing notice is accepted: `409 AI_DISCLOSURE_REQUIRED` (also a DB CHECK). Audited. |
| GET            | `/ai/usage`                                    | `ai.configure`                       | Today's (UTC) request count by outcome and the daily limit.                                                                                                                                                                  |
| GET / POST     | `/ai/knowledge`                                | `ai.configure`                       | Plain-text FAQ/policy entries: `kind`, `title` (≤160), `body` (≤2000), `active`; no control characters; at most 100 per business (`409 AI_KNOWLEDGE_LIMIT`). Audited.                                                        |
| PATCH / DELETE | `/ai/knowledge/:knowledgeId`                   | `ai.configure`                       | Another business's ID answers 404.                                                                                                                                                                                           |
| POST           | `/conversations/:conversationId/ai-suggestion` | `ai.suggest`                         | Body `{}`. Returns `{suggestion: {reply, needsHuman, reason, sources: [{type, id, label}], generatedAt}}`. Never sends.                                                                                                      |
| POST           | `/ai/test`                                     | `ai.configure`                       | Body `{message}` (≤1000, synthetic text). Same response; uses knowledge and products only.                                                                                                                                   |

Context (built per request, tenant-scoped in SQL): business name and currency; up to 40 active knowledge entries (≤8,000 characters); up to 25 active products ranked by word overlap with the conversation (name, SKU, category, price, stock, availability; never cost); the last 12 messages of the conversation as `customer`/`business` text (≤600 characters each). Customer names, Messenger IDs, emails, phones and credentials are never sent. The fixed system policy is separate from this data, which is sent as one JSON object labelled untrusted. The model gets no tools and must answer in JSON; the server validates the shape, strips thinking text, HTML and control characters, limits the reply to 1,000 characters, keeps only sources that were in the context, and replaces any draft containing the AI key, the Meta app secret or a credential-like value with a hand-over message (`needsHuman: true`). `needsHuman` and `reason` are the model's own judgement, not a calibrated confidence.

Errors, each with a "reply yourself" message: `AI_NOT_CONFIGURED` (503), `AI_DISABLED` / `AI_DISCLOSURE_REQUIRED` (409), `AI_DAILY_LIMIT` (429, per business per UTC day, `AI_DAILY_BUSINESS_LIMIT`), `RATE_LIMITED` (429, per user per 15 minutes, `AI_USER_REQUESTS_PER_15_MIN`), `AI_RATE_LIMITED` (429, provider; `details.retryAfterSeconds` when given), `AI_TIMEOUT` (504, `AI_TIMEOUT_MS`), `AI_MODEL_UNAVAILABLE` (503), `AI_INVALID_RESPONSE` / `AI_PROVIDER_ERROR` (502). Each provider attempt writes one `ai_usage` row with outcome, token counts and latency only.

#### AI auto-pilot (Phase 08 addendum, user decision 2026-12-12)

- `GET /ai/settings` also returns `settings.autopilot` (boolean). `PATCH /ai/settings` (owner) accepts `autopilot`. Turning it on while suggestions are off: `409 AI_AUTOPILOT_REQUIRES_SUGGESTIONS` (also a DB CHECK); turning suggestions off turns the auto-pilot off. Audited in `ai.settings_updated`.
- `GET /ai/usage` also returns `autopilotSent` (today, UTC) and `autopilotLimit`.
- No new route. The webhook worker hands each new customer message to the auto-pilot in the background. It replies only when the auto-pilot is on, the message is still the newest in the conversation, the caps allow it (`AI_AUTOPILOT_DAILY_LIMIT`, `AI_AUTOPILOT_CONVERSATION_HOURLY_LIMIT`), the AI does not ask for a person and cites at least one of the business's own knowledge/product items. It re-checks the switch and the newest message after generating, then sends through the normal Send API path (24-hour window, `accepted` status, audit). At most one run per customer message (unique key).
- Messages carry `sentBy`: `"ai"` for auto-pilot replies, `"person"` for inbox replies, `null` for history and customer messages. Conversations carry `autopilotHandoff`: the reason (`not_confident`, `no_source`, `ai_error`, `daily_limit`, `conversation_limit`, `window_closed`, `turned_off`, `superseded`, `delivery_unknown`, `send_failed`) when the auto-pilot handed the customer's latest message to a person, else `null`.
- Audit actions: `ai.autopilot_sent`, `ai.autopilot_handed_over` (actor null, metadata outcome/reason only). Each run pushes `inbox:updated` with IDs only.

#### Owner inventory assistant and stock alerts (Phase 08 addendum, user decision 2026-12-13)

| Method | Path                | Capability                        | Notes                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------ | ------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/inventory/alerts` | `inventory.read` (owner, manager) | Rule-based, no AI: active products with `stock_qty = 0` (`out_of_stock`) or `stock_qty <= low_stock_at` (`low_stock`), out of stock first, at most 100, plus exact `counts: {outOfStock, lowStock}`. Drafts and archived products are excluded.                                                                                                                                                                |
| POST   | `/ai/assistant`     | `ai.configure` (owner only)       | Body `{question}` (plain text, ≤500). Returns `{answer: {reply, needsHuman, reason, sources, generatedAt}}`. Read-only. Needs the accepted data-sharing notice (`409 AI_DISCLOSURE_REQUIRED`) but not reply suggestions turned on. Shares the per-user rate limit and the per-business daily AI limit, and has the same provider error codes as suggestions. Records `ai_usage` kind `assistant` with no text. |

Assistant context (tenant-scoped in SQL): business name and currency; totals and per-category counts over all active products; every alert product (≤30); up to 25 other products ranked by word overlap with the question (name, SKU, category, price, stock, low-stock level); and stock changes from the last 30 days (≤15, notes clipped to 80 characters). It never includes costs, customers, orders, finance, users or other businesses. The UI re-checks alerts every 60 s, when the tab becomes visible, and after a stock adjustment on the Inventory page; there is no Socket.IO push for alerts.

### Cookies

| Name (local http) | Name (https)              | Path           | Purpose                               |
| ----------------- | ------------------------- | -------------- | ------------------------------------- |
| `nexops_access`   | `__Host-nexops_access`    | `/`            | Access JWT (HS256, 15 min)            |
| `nexops_refresh`  | `__Secure-nexops_refresh` | `/api/v1/auth` | Opaque refresh token, rotated on use  |
| `nexops_csrf`     | `__Host-nexops_csrf`      | `/`            | CSRF key (the token is an HMAC of it) |

All are HttpOnly and SameSite=Lax, and Secure over https.
