# External stores · inbound v1

## Ownership

One custom source and one WooCommerce origin per business. An origin belongs to only one connection, even after disconnect. Use separate sources for separate orders: never submit the same sale through both adapters. IDs and versions are scoped to the connection. Only owners (channels.manage) can inspect or manage it in Integrations. No Shopify, stock export, status write-back or automatic refunds.

| Field       | Authority and reconciliation                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Catalog     | Owner explicitly maps a remote product ID and exact SKU. The same local item or SKU cannot be mapped twice in one connection. Woo preview reads 20 products per page; confirmation re-fetches the product and checks the preview and local match. New simple products import as drafts at the preview price, zero stock, no cost. Check price/currency, set stock and activate before use. No catalog updates from later imports. |
| Inventory   | NexOps only. Never copy remote stock, including after an order. A sale creates one negative movement per mapped line. A local cancellation or return restores through normal order transitions only. Maintain enough available stock on both sides manually; there is no cross-system reservation.                                                                                                                                |
| Order value | Validated source price times quantity, less discount, plus shipping. Exact decimal strings. Local cost is snapshotted, not the remote cost. Changed prices, items, fees or shipping go to review, never overwrite.                                                                                                                                                                                                                |
| Status      | Newly imported sales start pending with payment pending and method External. Track remote progress separately. No automatic confirmation, payment, fulfilment or refund. Older versions ignored, conflicting same-time versions and regressions reviewed. A cancellation, failure or refund before import creates a no-sale marker. After import, review against the local order before cancelling or returning it.               |
| Customer    | Optional shipping snapshot; separate local customer per imported order, no guessing identity across shops. Missing details appear as External buyer. Buyer counts therefore count separate guest records. No customer data in audit metadata or history responses.                                                                                                                                                                |

### Variants and shared stock (Commerce 2.2 E06)

- A mapping is one external product ID plus an optional variant ID, pointing at exactly one local SKU. A line with a variant never uses the mapping of its parent product. One SKU cannot be mapped twice in a connection.
- The SKU may be the business's own, or one that another business of the owner currently shares with this store. The order belongs to the store; stock comes from the business that holds it, once. If the sharing ends, orders with that item wait as failed (`GRANT_ENDED`) and can be replayed after it is shared again. The item does not have to be published in the store.
- A SKU of another business that is not shared is treated as unknown. If the store has its own item and a shared item with the same SKU, the mapping is refused until one SKU changes.
- Conflicts name their reason: already mapped, SKU used by another mapping, different letter case, archived, two local items, or listed twice in the shop. Mappings that will hold up orders are marked in the list.
- Imported products and variants are drafts with zero stock. They do not appear in the store or its editor until the owner publishes them.
- An external order never belongs to a store account and is never matched to one by email or phone. The buyer's email and any password data are not stored. Store orders and Page links never create external events, and an external order has no Page link.

## Custom server-to-server API

In Integrations → Custom API, issue a key, save it directly to a private server secret manager, copy the displayed endpoint, then map an external product ID to a NexOps SKU. The key only grants order submission to this connection. Rotate by issuing another; disconnect revokes immediately. Use HTTPS, never browser JavaScript. The key is displayed once and stored only as SHA-256.

POST `/api/v1/external/orders?connection=<public UUID>` with uncompressed JSON up to 256 KiB. No browser cookies or CSRF token. Authenticate with Bearer plus HMAC-SHA256 (lowercase hex) over ASCII Unix seconds, a dot, then the **exact UTF-8 request bytes**. Clocks must agree within five minutes. Example using Node.js; both environment variables below belong on the sending server, not in NexOps:

```js
import { createHmac } from 'node:crypto';

const url = process.env.NEXOPS_ORDER_ENDPOINT;
const key = process.env.NEXOPS_ORDER_KEY;
const body = JSON.stringify({
  id: 'RL-210',
  updatedAt: '2026-12-01T10:00:00.000Z',
  status: 'processing',
  currency: 'BDT',
  items: [{ id: '17', sku: 'SCARF-17', quantity: 2, unitPrice: '750.00' }],
  discount: '0',
  deliveryFee: '50',
  total: '1550.00',
});
const time = String(Math.floor(Date.now() / 1000));
const signature = createHmac('sha256', key)
  .update(time + '.')
  .update(body)
  .digest('hex');
const response = await fetch(url, {
  method: 'POST',
  redirect: 'error',
  headers: {
    'Content-Type': 'application/json',
    Authorization: 'Bearer ' + key,
    'X-NexOps-Timestamp': time,
    'X-NexOps-Signature': signature,
  },
  body,
});
if (response.status !== 202) throw new Error('Order submission failed: ' + response.status);
```

- IDs: 1–80 ASCII letters, digits, dot, dash or underscore. SKU: 1–80 characters. Optional `variantId` on an item, same format as an ID. 1–50 distinct products or variants, integer quantities 1–100000. Currency: three uppercase letters matching the business. Amounts: nonnegative, at most ten whole and two fractional digits. Optional `shipping`: name (required, 160), phone (32), address (300), city (80). Unknown properties rejected.
- Status: pending, on-hold, processing, completed, cancelled, failed or refunded. Supply the actual source modification time in UTC (year 2000 onward, at most five minutes ahead), millisecond resolution. The connection + order ID + version bind each normalized snapshot. Keep them stable across retries; re-sign with fresh request time. Newer versions do not create another order.
- 202 `{"duplicate":false}` means queued, not imported; true means previously received. Check import history for the result. 400 invalid JSON, 401 invalid/revoked credentials, signature or timestamp, 409 conflicting custom version, 413 oversized, 415 wrong encoding/type, 422 invalid snapshot, 429 throttled. Retry network errors, 429 and 5xx with backoff, not permanent validation errors.

## WooCommerce

Configure the encryption key and exact approved origin per [RUNBOOK](./RUNBOOK.md). In WooCommerce create read-only REST keys for a user who can read orders and products. Enter them privately in Integrations → WooCommerce. Test and connect performs authenticated REST v3 GET requests for both resources. Preview and confirm product mappings. Use the displayed URL and one-time secret for **both** order.created and order.updated webhooks, REST v3. Reconnect rotates the secret; update both hooks. Remove obsolete hooks and revoke replaced REST keys in WooCommerce itself.

- POST `/api/v1/webhooks/woocommerce?connection=<public UUID>`; base64 HMAC-SHA256 over the raw JSON via X-WC-Webhook-Signature. Woo does not sign a separate timestamp. Use the signed body’s order ID, date_modified_gmt and normalized digest, not mutable delivery headers. A form ping containing only webhook_id receives 204 without writing anything.
- Supports simple products and variations with a SKU (the variation's own ID and SKU identify the line), two-decimal amounts, line subtotals evenly divisible into unit prices, coupons consistent with line totals, shipping, zero tax and no extra fee lines. Grouped and external products, unsupported statuses, tax, extra fees and inconsistent totals are rejected, not silently rounded or discarded. Authenticated unsupported order snapshots with an ID create a review notice. No partial-refund accounting.
- Check recent orders reads orders modified in the last seven days, 20 per press, and queues the ones not yet received. Unsupported ones get one review notice.
- Reconcile by numeric order ID to fetch a missed order or current version. Review differences in the shop and Orders. Do not re-enter a sale manually to retry it.
- HTTPS default port only, DNS names on the server allowlist, public IPv4 only, all returned A records checked and a validated address pinned with original TLS name. No redirects, HTTP fallback, private-network exception or credentials in URLs. 10 seconds and 2 MB per response.
- References: [authentication](https://developer.woocommerce.com/docs/apis/rest-api/authentication/), [webhooks](https://developer.woocommerce.com/docs/apis/rest-api/v3/webhooks/), [orders](https://developer.woocommerce.com/docs/apis/rest-api/v3/orders/), [products](https://developer.woocommerce.com/docs/apis/rest-api/v3/products/).

## Recovery

The worker checks up to ten due events every five seconds. Stock and transient failures retry after 15, 30, 60 and 120 seconds, then stop. Fix missing mappings, ended sharing, inactive products, missing decryption keys or currency mismatches before replaying a failed event. Completed, ignored and review events cannot be replayed into another sale. Connection locks serialize imports, disconnects and mapping changes; event completion and canonical placement commit together. Disconnect pauses pending imports, retains identity and mappings and erases access credentials. Reconnecting the same source resumes outstanding work. Failed and queued payloads remain encrypted until processed; protect backups and the encryption key. Successful, ignored and review events retain metadata only.
