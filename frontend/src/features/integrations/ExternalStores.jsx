import { useState } from 'react';
import { Link } from 'react-router';
import { apiRequest } from '../../lib/apiClient.js';
import { useResource } from '../../shared/lib/useResource.js';
import { Button } from '../../shared/ui/Button.jsx';
import { Card } from '../../shared/ui/Card.jsx';
import { Field, Input } from '../../shared/ui/form.jsx';
import { Skeleton } from '../../shared/ui/states.jsx';

const errors = {
  INVALID_SNAPSHOT:
    'Unsupported amounts or order format. Check the shop and reconcile by order ID.',
  MAPPING_REQUIRED: 'Map the external product ID, variant and SKU, then replay.',
  GRANT_ENDED:
    'The business that supplies a shared item no longer lets this store sell it. Share it again, then replay.',
  PRODUCT_UNAVAILABLE: 'Check the mapped SKU and activate the product before replaying.',
  CURRENCY_MISMATCH: 'The order currency differs from this business.',
  INSUFFICIENT_STOCK: 'Not enough local stock. Check inventory.',
  CHECK_RETURN: 'Check the remote cancellation or refund against the local order.',
  SNAPSHOT_CHANGED: 'The remote order changed. Review the original before correcting locally.',
  STATUS_CONFLICT: 'Remote status conflicts with the saved order.',
  VERSION_COLLISION: 'Conflicting updates have the same timestamp.',
  OLDER_VERSION: 'A newer version exists.',
  NO_SALE: 'Cancelled or refunded before import.',
  KEY_UNAVAILABLE: 'Check the server encryption key.',
};
/** Why a remote product cannot be matched. The server sends the reason. */
const conflicts = {
  mapped: 'Already mapped',
  sku_used: 'SKU or product already used by another mapping',
  sku_case: 'SKU differs in upper or lower case',
  archived: 'The product with this SKU is archived',
  ambiguous: 'Two items in your store have this SKU',
  duplicate: 'The shop lists this SKU more than once',
};
const problems = {
  grant_ended: 'No longer shared with this store. Orders with it will wait.',
  sku_changed: 'SKU changed. Orders with it will wait.',
  not_active: 'Not active. Orders with it will wait.',
};
const stateNames = {
  queued: 'Waiting',
  done: 'Imported',
  ignored: 'Not needed',
  failed: 'Failed',
  review: 'Needs review',
};
const remoteName = (p) => p.remoteId + (p.variantId ? ' / ' + p.variantId : '');
const orders = (n) => n + (n === 1 ? ' order' : ' orders');
function Entry({ label, name, type = 'text', placeholder, optional = false }) {
  return (
    <Field label={label} optional={optional}>
      {(ids) => (
        <Input
          {...ids}
          name={name}
          type={type}
          placeholder={placeholder}
          autoComplete="off"
          required={!optional}
          className="h-11"
        />
      )}
    </Field>
  );
}
function Pages({ value, more, onChange }) {
  if (!more && value === 1) return null;
  return (
    <div className="flex flex-wrap gap-2 items-center">
      <Button disabled={value === 1} onClick={() => onChange(value - 1)}>
        Previous
      </Button>
      Page {value}
      <Button disabled={!more} onClick={() => onChange(value + 1)}>
        Next
      </Button>
    </div>
  );
}
function StorePanel({
  businessId,
  provider,
  connection: c,
  available,
  refresh,
  eventPage,
  setEventPage,
  mappingPage,
  setMappingPage,
}) {
  const woo = provider === 'woo';
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [issued, setIssued] = useState('');
  const [preview, setPreview] = useState(null);
  const [family, setFamily] = useState(null);
  const [page, setPage] = useState(1);
  const [confirm, setConfirm] = useState('');
  const [setup, setSetup] = useState(false);
  const [sweepPage, setSweepPage] = useState(1);
  const endpoint = '/api/v1/' + (woo ? 'webhooks/woocommerce' : 'external/orders') + '?connection=';
  async function act(action, fields = {}, nextFamily) {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await apiRequest('/businesses/' + businessId + '/external-stores', {
        method: 'POST',
        body: { provider, action, ...fields },
        timeoutMs: 30000,
      });
      setConfirm('');
      if (action === 'preview') {
        setPreview(result.products);
        setPage(fields.page);
        setFamily(nextFamily ?? null);
        return;
      }
      setPreview(null);
      setFamily(null);
      if (action === 'connect') {
        setIssued(result.issued);
        setSetup(false);
      }
      if (action === 'disconnect') {
        setIssued('');
        setSetup(false);
      }
      setMessage(
        {
          unmap: 'Mapping removed. Existing orders are unchanged.',
          map: 'Product mapping saved.',
          replay: 'Retry requested.',
          reconcile: result.duplicate
            ? 'Already received. Check import history.'
            : 'Reconciliation requested.',
          sweep:
            action === 'sweep' &&
            `${orders(result.received)} fetched, ${result.duplicates} already received` +
              (result.rejected ? `, ${result.rejected} not supported` : '') +
              (result.more ? '. There are more; check the next page.' : '.'),
          disconnect: 'Credentials revoked. Imports paused.',
        }[action] || '',
      );
      if (action === 'sweep') setSweepPage(result.more ? fields.page + 1 : 1);
      refresh();
      return true;
    } catch (e) {
      setError(e.message || 'Request failed. Try again.');
    } finally {
      setBusy(false);
    }
  }
  function submit(action) {
    return (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const fields = Object.fromEntries([...new FormData(form)].filter(([, value]) => value));
      if (action === 'connect') form.reset();
      act(action, fields).then((ok) => {
        if (ok && action === 'map') form.reset();
      });
    };
  }
  return (
    <div className="min-w-0 space-y-4 text-[13px] wrap-anywhere">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-head text-[17px] leading-snug font-semibold">
            {woo ? 'WooCommerce' : 'Custom store API'}
          </h3>
          <p className="mt-1 text-muted">
            {c?.enabled
              ? woo
                ? c.origin
                : 'Inbound key active'
              : c
                ? 'Disconnected'
                : 'Not connected'}{' '}
            · Last import: {c?.lastSync ? new Date(c.lastSync).toLocaleString() : 'None'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {available && (
            <Button
              className="min-h-11"
              variant={c?.enabled ? 'secondary' : 'primary'}
              disabled={busy}
              onClick={() => {
                setSetup(!setup);
                setConfirm('');
              }}
            >
              {setup
                ? 'Close setup'
                : c?.enabled
                  ? woo
                    ? 'Reconnect'
                    : 'Rotate key'
                  : woo
                    ? 'Connect WooCommerce'
                    : 'Create API key'}
            </Button>
          )}
          {c?.enabled && (
            <Button className="min-h-11" disabled={busy} onClick={() => setConfirm('disconnect')}>
              Disconnect
            </Button>
          )}
        </div>
      </div>
      {!available && (
        <p className="text-muted">
          {woo
            ? 'The server needs an encryption key and an approved WooCommerce HTTPS origin.'
            : 'Server encryption is not configured.'}
        </p>
      )}
      {setup && (
        <form onSubmit={submit('connect')} className="grid gap-3 rounded-ui border border-line p-4">
          {woo ? (
            <>
              <Entry
                label="Shop origin"
                name="origin"
                type="url"
                placeholder={c?.origin || 'https://shop.example.com'}
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <Entry label="Read-only consumer key" name="key" type="password" />
                <Entry label="Consumer secret" name="secret" type="password" />
              </div>
              <p>
                Use read-only REST credentials. A successful test issues a new signing secret for
                order.created and order.updated webhooks.
              </p>
            </>
          ) : (
            <p>
              The key can submit signed orders to this business only. Keep it on your server. It
              will be shown once.
            </p>
          )}
          {c?.enabled && (
            <p>
              Replacing credentials immediately revokes the previous{' '}
              {woo ? 'webhook secret' : 'key'}.
            </p>
          )}
          <Button
            type="submit"
            variant="primary"
            className="min-h-11 justify-self-start"
            loading={busy}
          >
            {woo ? 'Test and connect' : c?.enabled ? 'Confirm rotation' : 'Issue key'}
          </Button>
        </form>
      )}
      {confirm === 'disconnect' && (
        <div className="space-y-2 rounded-ui border border-line p-3">
          <p>Revoke access and pause queued imports? Orders and mappings will remain.</p>
          <Button variant="danger" disabled={busy} onClick={() => act('disconnect')}>
            Confirm disconnect
          </Button>{' '}
          <Button onClick={() => setConfirm('')}>Cancel</Button>
        </div>
      )}
      {issued && (
        <div className="space-y-2 rounded-ui border border-primary p-3">
          <p>Save this {woo ? 'webhook secret' : 'API key'} now. It won’t be shown again.</p>
          <code className="block select-all" aria-label="One-time credential">
            {issued}
          </code>
          <Button onClick={() => setIssued('')}>I saved it</Button>
        </div>
      )}
      {c?.enabled && (
        <>
          <p className="text-muted">
            {woo ? 'Webhook URL' : 'Order endpoint'}
            <code className="mt-1 block select-all text-fg">
              {window.location.origin + endpoint + c.publicId}
            </code>
          </p>
          <div className="space-y-3 border-t border-line pt-4">
            <h4 className="font-semibold">Product mappings</h4>
            <p className="text-muted">
              Match each external product or variant to one exact SKU: your own, or one another of
              your businesses shares with this store.{' '}
              {woo &&
                'Unmatched products import as drafts with zero stock. Activate and stock them before replay.'}
            </p>
            {woo ? (
              <>
                <Button disabled={busy} onClick={() => act('preview', { page: 1 })}>
                  Preview products
                </Button>
                {family && (
                  <div className="flex flex-wrap items-center gap-2">
                    <strong>Variants of {family.name}</strong>
                    <Button
                      variant="ghost"
                      disabled={busy}
                      onClick={() => act('preview', { page: 1 })}
                    >
                      Back to products
                    </Button>
                  </div>
                )}
                {preview && (
                  <div className="divide-y divide-line">
                    {!preview.length && <p>No more products.</p>}
                    {preview.map((p, i) => (
                      <div
                        key={i}
                        className="flex flex-wrap items-center justify-between gap-2 py-3"
                      >
                        <span>
                          {p.decision === 'unsupported' && 'Unsupported product or missing SKU'}
                          {p.decision === 'variants' && p.name}
                          {p.sku &&
                            `${p.name} · ${p.sku} · ${p.price} → ${p.local || (p.decision === 'import' ? 'New draft' : 'No match')}`}
                          {p.localSource && ` (shared by ${p.localSource})`}
                        </span>
                        {p.decision === 'variants' && (
                          <Button
                            disabled={busy}
                            aria-label={'Show variants of ' + p.name}
                            onClick={() => act('preview', { page: 1, productId: p.id }, p)}
                          >
                            Show variants
                          </Button>
                        )}
                        {['map', 'import'].includes(p.decision) && (
                          <Button
                            disabled={busy}
                            onClick={() =>
                              act('map', {
                                id: p.id,
                                ...(p.variantId ? { variantId: p.variantId } : {}),
                                preview: p.preview,
                                mode: p.decision,
                              })
                            }
                          >
                            {p.decision === 'map' ? 'Confirm match' : 'Import draft'}
                          </Button>
                        )}
                        {p.decision === 'conflict' && (
                          <span className="text-warning">
                            {conflicts[p.reason] ?? 'Mapped or conflicting SKU'}
                          </span>
                        )}
                        {p.decision === 'unsupported' && <span>Skipped</span>}
                      </div>
                    ))}
                    <div className="flex flex-wrap items-center gap-3 pt-2">
                      <Button
                        disabled={busy || page === 1}
                        onClick={() =>
                          act(
                            'preview',
                            { page: page - 1, ...(family ? { productId: family.id } : {}) },
                            family,
                          )
                        }
                      >
                        Previous
                      </Button>
                      Page {page}
                      <Button
                        disabled={busy || preview.length < 20 || page === 500}
                        onClick={() =>
                          act(
                            'preview',
                            { page: page + 1, ...(family ? { productId: family.id } : {}) },
                            family,
                          )
                        }
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <form
                onSubmit={submit('map')}
                className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]"
              >
                <Entry name="id" label="External product ID" />
                <Entry name="variantId" label="Variant ID" optional />
                <Entry name="sku" label="NexOps SKU" />
                <Button type="submit" disabled={busy} className="min-h-11">
                  Map product
                </Button>
              </form>
            )}
            {c.mappings.length ? (
              <ul className="divide-y divide-line">
                {c.mappings.map((p) => (
                  <li key={remoteName(p)} className="py-2">
                    {remoteName(p)} → {p.name} · {p.sku}
                    {p.sourceName && ` · stock from ${p.sourceName}`}{' '}
                    {p.problem && <span className="text-warning">{problems[p.problem]}</span>}{' '}
                    <Button
                      variant="ghost"
                      disabled={busy}
                      aria-label={'Remove mapping of ' + remoteName(p)}
                      onClick={() => setConfirm('remove:' + remoteName(p))}
                    >
                      Remove mapping
                    </Button>
                    {confirm === 'remove:' + remoteName(p) && (
                      <div>
                        <p>
                          Future orders will need a new mapping. Existing orders will not change.
                        </p>
                        <Button
                          disabled={busy}
                          variant="danger"
                          onClick={() =>
                            act('unmap', {
                              id: p.remoteId,
                              ...(p.variantId ? { variantId: p.variantId } : {}),
                              sku: p.sku,
                            })
                          }
                        >
                          Confirm removal
                        </Button>{' '}
                        <Button onClick={() => setConfirm('')}>Cancel</Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted">No products mapped yet.</p>
            )}
            <Pages value={mappingPage} more={c.moreMappings} onChange={setMappingPage} />
          </div>
          {woo && (
            <div className="space-y-2">
              <h4 className="font-semibold">Missed orders</h4>
              <p className="text-muted">
                Fetches orders changed in the last 7 days, 20 at a time. Orders already received are
                not imported again.
              </p>
              <Button disabled={busy} onClick={() => act('sweep', { page: sweepPage })}>
                {sweepPage === 1 ? 'Check recent orders' : 'Check page ' + sweepPage}
              </Button>
            </div>
          )}
          {woo && (
            <form className="flex flex-wrap items-end gap-2" onSubmit={submit('reconcile')}>
              <Entry name="id" label="WooCommerce order ID" />
              <Button type="submit" className="min-h-11" disabled={busy}>
                Reconcile order
              </Button>
            </form>
          )}
        </>
      )}
      {busy && <p role="status">Checking store…</p>}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {c && (
        <div className="space-y-2 border-t border-line pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-semibold">Import history</h4>
            <Link className="text-primary" to={'/app/' + businessId + '/orders?source=external'}>
              External orders →
            </Link>
          </div>
          {c.counts && c.counts.failed + c.counts.review > 0 && (
            <p className="text-warning">
              {[
                c.counts.failed && orders(c.counts.failed) + ' failed',
                c.counts.review && orders(c.counts.review) + ' to review',
              ]
                .filter(Boolean)
                .join(', ')}
              .
            </p>
          )}
          {!c.events.length && <p className="text-muted">No orders received yet.</p>}
          {c.events.map((e) => (
            <div
              key={e.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-ui bg-surface-2 p-3"
            >
              <div>
                <p className="font-medium">
                  {e.remoteId} · {stateNames[e.state] ?? e.state} ·{' '}
                  {e.failure === 'INVALID_SNAPSHOT'
                    ? 'Rejected before import'
                    : new Date(e.version).toLocaleString()}
                </p>
                {e.orderNumber && (
                  <p>
                    {e.orderNumber} · Local: {e.localStatus} · Remote: {e.remoteStatus}
                  </p>
                )}
                {e.failure && <p>{errors[e.failure] || 'Check this import before retrying.'}</p>}
                {e.retryAt && (
                  <p className="text-muted">
                    Attempt {e.attempts} of 5. Next try {new Date(e.retryAt).toLocaleTimeString()}.
                  </p>
                )}
              </div>
              {e.state === 'failed' && c.enabled && (
                <Button disabled={busy} onClick={() => act('replay', { eventId: e.id })}>
                  Replay
                </Button>
              )}
            </div>
          ))}
          <Pages value={eventPage} more={c.moreEvents} onChange={setEventPage} />
        </div>
      )}
    </div>
  );
}

export function ExternalStores({ businessId }) {
  const [provider, setProvider] = useState('woo');
  const [eventPage, setEventPage] = useState(1);
  const [mappingPage, setMappingPage] = useState(1);
  const query = '?' + new URLSearchParams({ eventPage, mappingPage });
  const resource = useResource('stores:' + businessId + query, (signal) =>
    apiRequest('/businesses/' + businessId + '/external-stores' + query, { signal }),
  );
  const data = resource.data;
  return (
    <Card className="mb-6 min-w-0 space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-head text-[17px] leading-snug font-semibold">External stores</h2>
        <Button onClick={resource.reload}>Refresh stores</Button>
      </div>
      <p className="text-[13px] text-muted">
        Inbound orders only. NexOps controls inventory, fulfilment and payment status. Store prices
        and shipping fees are saved with each order.
      </p>
      <div className="flex flex-wrap gap-2">
        {['woo', 'custom'].map((value) => (
          <Button
            className="min-h-11"
            key={value}
            variant={provider === value ? 'primary' : 'secondary'}
            aria-pressed={provider === value}
            onClick={() => {
              setProvider(value);
              setEventPage(1);
              setMappingPage(1);
            }}
          >
            {value === 'woo' ? 'WooCommerce' : 'Custom API'}
          </Button>
        ))}
      </div>
      {resource.status === 'loading' && <Skeleton className="h-24" />}
      {resource.status === 'error' && <p role="alert">Could not load stores. Try refreshing.</p>}
      {data && (
        <StorePanel
          key={provider}
          eventPage={eventPage}
          setEventPage={setEventPage}
          mappingPage={mappingPage}
          setMappingPage={setMappingPage}
          provider={provider}
          businessId={businessId}
          available={data.configured && (provider === 'custom' || data.wooAvailable)}
          connection={data.connections.find((c) => c.provider === provider)}
          refresh={resource.reload}
        />
      )}
    </Card>
  );
}
