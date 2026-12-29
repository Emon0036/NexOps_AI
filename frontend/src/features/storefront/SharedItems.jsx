import { PackagePlus, Store } from 'lucide-react';
import { useState } from 'react';
import { describeAuthError } from '../auth/authErrors.js';
import { FormAlert } from '../auth/FormAlert.jsx';
import { useMediaQuery } from '../../shared/lib/useMediaQuery.js';
import { useResource } from '../../shared/lib/useResource.js';
import { Badge } from '../../shared/ui/Badge.jsx';
import { Button } from '../../shared/ui/Button.jsx';
import { Card } from '../../shared/ui/Card.jsx';
import { Modal } from '../../shared/ui/Dialog.jsx';
import { Field, Input, SearchInput, Select, Toggle } from '../../shared/ui/form.jsx';
import { Pagination } from '../../shared/ui/Pagination.jsx';
import { Segmented } from '../../shared/ui/Tabs.jsx';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states.jsx';
import { td, th, tr } from '../../shared/ui/table.js';
import { useToast } from '../../shared/ui/Toast.jsx';
import { AssignmentFields } from './AssignmentFields.jsx';
import { BLOCK_REASONS, checkboxClass, useDebounced, useStoreCatalog } from './storeCatalog.js';
import {
  formatMoney,
  grantListings,
  listListings,
  listSourceProducts,
  listSources,
  revokeListing,
  updateListing,
} from './storefrontApi.js';

const FILTERS = [
  { value: 'active', label: 'In this store' },
  { value: 'revoked', label: 'Removed' },
];

const STATE_BADGE = {
  active: null,
  blocked: { tone: 'warning', label: 'Blocked' },
  revoked: { tone: 'neutral', label: 'Removed' },
};

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Chooses SKUs of another business the owner also owns; previews, then adds them. */
function AddItemsDialog({ businessId, onClose, onAdded }) {
  const sources = useResource(`store-sources:${businessId}`, (s) => listSources(businessId, s));
  const [sourceId, setSourceId] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState([]);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const query = useDebounced(search.trim(), 300);
  const products = useResource(
    sourceId ? `source:${businessId}:${sourceId}:${query}:${page}` : null,
    (s) => listSourceProducts(businessId, sourceId, { search: query, page }, s),
  );

  async function send(previewOnly) {
    setPending(true);
    setError('');
    try {
      const result = await grantListings(businessId, {
        sourceBusinessId: sourceId,
        productIds: selected,
        preview: previewOnly,
      });
      if (previewOnly) setPreview(result.preview);
      else onAdded(result.granted.length);
    } catch (e) {
      setError(describeAuthError(e).message);
    }
    setPending(false);
  }

  const toggle = (id, on) => {
    setPreview(null);
    setSelected((list) => (on ? [...list, id] : list.filter((value) => value !== id)));
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Add items from another business"
      desc="The items stay in their own business: stock, price and cost are read from there and nothing is copied."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          {preview ? (
            <Button
              variant="primary"
              loading={pending}
              disabled={preview.grantable.length === 0}
              onClick={() => send(false)}
            >
              {`Add ${plural(preview.grantable.length, 'item')}`}
            </Button>
          ) : (
            <Button
              variant="primary"
              loading={pending}
              disabled={selected.length === 0}
              onClick={() => send(true)}
            >
              {selected.length ? `Check ${plural(selected.length, 'item')}` : 'Check items'}
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <FormAlert message={error} />}
        {sources.status === 'ready' && sources.data.sources.length === 0 ? (
          <p className="text-[13px] text-muted">
            You don’t own another business. Items from other owners can’t be added.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="From business">
              {(ids) => (
                <Select
                  {...ids}
                  value={sourceId}
                  disabled={sources.status !== 'ready'}
                  onChange={(e) => {
                    setSourceId(e.target.value);
                    setSelected([]);
                    setPreview(null);
                    setPage(1);
                  }}
                >
                  <option value="">Choose a business</option>
                  {(sources.data?.sources ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {`${s.name} (${plural(s.activeProducts, 'active product')})`}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            {sourceId && (
              <SearchInput
                value={search}
                onChange={(value) => {
                  setSearch(value);
                  setPage(1);
                }}
                label="Search items"
                placeholder="Search by name, SKU or category"
                className="self-end"
              />
            )}
          </div>
        )}
        {sourceId && products.status === 'loading' && <Skeleton className="h-40" />}
        {sourceId && products.status === 'error' && (
          <ErrorState
            body="Items couldn't be loaded."
            action={<Button onClick={products.reload}>Try again</Button>}
          />
        )}
        {sourceId && products.status === 'ready' && (
          <>
            {products.data.items.length === 0 ? (
              <p className="text-[13px] text-muted">No matching items.</p>
            ) : (
              <ul className="m-0 flex max-h-80 list-none flex-col overflow-y-auto rounded-ui border border-line p-0">
                {products.data.items.map((p) => {
                  const listed = p.listing?.status === 'active';
                  const disabled = listed || p.status !== 'active';
                  return (
                    <li key={p.id} className="border-t border-line first:border-t-0">
                      <label className="flex min-h-11 items-center gap-3 px-3 py-2 text-[13px]">
                        <input
                          type="checkbox"
                          className={checkboxClass}
                          disabled={disabled}
                          checked={selected.includes(p.id)}
                          onChange={(e) => toggle(p.id, e.target.checked)}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{p.name}</span>
                          <span className="tabular block truncate text-xs text-muted">
                            {`${p.sku}${p.category ? `, ${p.category}` : ''}, ${p.stockQty} in stock`}
                          </span>
                        </span>
                        {listed && <Badge>In store</Badge>}
                        {p.status !== 'active' && <Badge>Archived</Badge>}
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
            <Pagination
              page={page}
              pageSize={products.data.pageSize}
              total={products.data.total}
              onPage={setPage}
              noun="items"
            />
          </>
        )}
        {preview && (
          <div role="status" className="text-[13px]">
            <p>
              {preview.grantable.length
                ? `${plural(preview.grantable.length, 'item')} will be added as hidden items. Show them from the list when ready.`
                : 'None of the selected items can be added.'}
            </p>
            {preview.blocked.length > 0 && (
              <ul className="mt-1 list-disc pl-5 text-muted">
                {preview.blocked.map((b) => (
                  <li key={b.productId}>
                    {`${b.name ?? 'Unknown item'}: ${
                      b.reason === 'already_listed'
                        ? 'already in this store'
                        : (BLOCK_REASONS[b.reason] ?? b.reason)
                    }`}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

function ListingDialog({ businessId, listing, catalog, onClose, onSaved }) {
  const [slug, setSlug] = useState(listing.slug ?? '');
  const [assigned, setAssigned] = useState({
    collectionIds: listing.collectionIds,
    pageLinkIds: listing.pageLinkIds,
  });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function save() {
    setPending(true);
    setErrors({});
    setError('');
    try {
      const body = { ...assigned };
      if (slug.trim() && slug.trim() !== listing.slug) body.slug = slug.trim();
      const { listing: saved } = await updateListing(businessId, listing.id, body);
      onSaved(saved);
    } catch (e) {
      const { message, fields } = describeAuthError(e);
      setErrors(fields);
      setError(message);
      setPending(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={listing.name}
      desc={`SKU ${listing.sku}, stock and price from ${listing.stockOwner.name}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={pending} onClick={save}>
            Save changes
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {error && <FormAlert message={error} />}
        <Field
          label="Product address"
          optional
          error={errors.slug}
          hint={slug ? `…/products/${slug}` : 'Created from the product name when you show it.'}
        >
          {(ids) => (
            <Input
              {...ids}
              maxLength={160}
              autoCapitalize="none"
              spellCheck={false}
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
            />
          )}
        </Field>
        <AssignmentFields
          catalog={catalog}
          collectionIds={assigned.collectionIds}
          pageLinkIds={assigned.pageLinkIds}
          onChange={setAssigned}
        />
        <p className="text-xs text-muted">
          {`Photos, brand, category and variants are edited in ${listing.stockOwner.name}.`}
        </p>
      </div>
    </Modal>
  );
}

/** Items granted to this store by other businesses of the same owner. */
export function SharedItems({ businessId, currency, canPublish, canManage, onChanged }) {
  const { toast } = useToast();
  const [search, setSearch] = useState('');
  const [state, setState] = useState('active');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const query = useDebounced(search.trim(), 300);
  const wide = useMediaQuery('(min-width: 768px)');
  const catalog = useStoreCatalog(businessId);
  const resource = useResource(`store-listings:${businessId}:${state}:${query}:${page}`, (s) =>
    listListings(businessId, { search: query, state, page }, s),
  );

  function replace(listing) {
    resource.setData({
      ...resource.data,
      items: resource.data.items.map((l) => (l.id === listing.id ? listing : l)),
    });
    onChanged?.();
  }

  async function publish(listing, published) {
    setBusyId(listing.id);
    try {
      const { listing: saved } = await updateListing(businessId, listing.id, { published });
      replace(saved);
      toast({ title: published ? `${saved.name} shown in the store` : `${saved.name} hidden` });
    } catch (e) {
      toast({ title: describeAuthError(e).message, tone: 'error' });
    }
    setBusyId(null);
  }

  async function remove() {
    setBusyId(removing.id);
    try {
      await revokeListing(businessId, removing.id);
      toast({ title: `${removing.name} removed from the store` });
      setRemoving(null);
      resource.reload();
      onChanged?.();
    } catch (e) {
      toast({ title: describeAuthError(e).message, tone: 'error' });
    }
    setBusyId(null);
  }

  const toggle = (l) => (
    <Toggle
      label={`Show ${l.name} in the store`}
      checked={l.published}
      disabled={!canPublish || busyId === l.id || l.state !== 'active'}
      onChange={(next) => publish(l, next)}
    />
  );
  const badge = (l) =>
    STATE_BADGE[l.state] && (
      <Badge tone={STATE_BADGE[l.state].tone}>
        {l.state === 'blocked' ? BLOCK_REASONS[l.blockedReason] : STATE_BADGE[l.state].label}
      </Badge>
    );
  const actions = (l) =>
    l.state !== 'revoked' && (
      <div className="flex shrink-0 justify-end gap-1">
        {canPublish && (
          <Button size="xs" onClick={() => setEditing(l)}>
            Edit
          </Button>
        )}
        {canManage && (
          <Button size="xs" variant="ghost" onClick={() => setRemoving(l)}>
            Remove
          </Button>
        )}
      </div>
    );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput
          value={search}
          onChange={(value) => {
            setSearch(value);
            setPage(1);
          }}
          label="Search shared items"
          placeholder="Search by name, SKU or business"
          className="sm:w-72"
        />
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            value={state}
            onChange={(value) => {
              setState(value);
              setPage(1);
            }}
            options={FILTERS}
            label="Show items"
          />
          {canManage && (
            <Button variant="primary" onClick={() => setAdding(true)}>
              <PackagePlus aria-hidden="true" />
              Add items
            </Button>
          )}
        </div>
      </div>

      {resource.status === 'loading' && (
        <Card>
          <Skeleton className="m-5 h-40" />
        </Card>
      )}
      {resource.status === 'error' && (
        <Card>
          <ErrorState
            body="Shared items couldn't be loaded."
            action={<Button onClick={resource.reload}>Try again</Button>}
          />
        </Card>
      )}
      {resource.status === 'ready' && resource.data.items.length === 0 && (
        <Card>
          <EmptyState
            icon={<Store />}
            title={
              query
                ? 'No matching items'
                : state === 'revoked'
                  ? 'Nothing removed'
                  : 'No shared items yet'
            }
            body={
              query
                ? 'Try another search.'
                : canManage
                  ? 'Sell products of your other businesses here, such as perfume from your Elora business, without copying stock.'
                  : 'An owner can add products of their other businesses to this store.'
            }
          />
        </Card>
      )}
      {resource.status === 'ready' && resource.data.items.length > 0 && (
        <Card className="overflow-hidden">
          {!wide ? (
            <ul className="m-0 list-none p-0" aria-label="Shared items">
              {resource.data.items.map((l) => (
                <li
                  key={l.id}
                  className="flex flex-col gap-2 border-t border-line px-4 py-3 first:border-t-0"
                >
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium">{l.name}</div>
                      <div className="tabular mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-muted">
                        <span>{l.stockOwner.name}</span>
                        <span>{formatMoney(l.price, currency)}</span>
                        {l.stockQty === 0 ? (
                          <span className="text-danger">Sold out</span>
                        ) : (
                          <span>{`${l.stockQty} in stock`}</span>
                        )}
                        {badge(l)}
                      </div>
                    </div>
                    {toggle(l)}
                  </div>
                  {actions(l)}
                </li>
              ))}
            </ul>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <caption className="sr-only">
                  Items shared into this store by your other businesses
                </caption>
                <thead>
                  <tr>
                    <th className={th}>Item</th>
                    <th className={th}>Stock owner</th>
                    <th className={`${th} text-right`}>Price</th>
                    <th className={`${th} text-right`}>Stock</th>
                    <th className={th}>In store</th>
                    <th className={th}>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {resource.data.items.map((l) => (
                    <tr key={l.id} className={tr}>
                      <td className={td}>
                        <div className="flex items-center gap-2">
                          <div className="min-w-0">
                            <div className="max-w-[260px] truncate font-medium">{l.name}</div>
                            <div className="text-xs text-muted">{l.sku}</div>
                          </div>
                          {badge(l)}
                        </div>
                      </td>
                      <td className={`${td} text-muted`}>{l.stockOwner.name}</td>
                      <td className={`${td} tabular text-right`}>
                        {formatMoney(l.price, currency)}
                      </td>
                      <td className={`${td} tabular text-right`}>
                        {l.stockQty === 0 ? (
                          <span className="text-danger">Sold out</span>
                        ) : (
                          l.stockQty
                        )}
                      </td>
                      <td className={td}>{toggle(l)}</td>
                      <td className={`${td} text-right`}>{actions(l)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="border-t border-line px-5 py-3">
            <Pagination
              page={page}
              pageSize={resource.data.pageSize}
              total={resource.data.total}
              onPage={setPage}
              noun="items"
            />
          </div>
        </Card>
      )}

      {adding && (
        <AddItemsDialog
          businessId={businessId}
          onClose={() => setAdding(false)}
          onAdded={(count) => {
            setAdding(false);
            setState('active');
            resource.reload();
            toast({ title: `${plural(count, 'item')} added. Show them when ready.` });
          }}
        />
      )}
      {editing && (
        <ListingDialog
          businessId={businessId}
          listing={editing}
          catalog={catalog}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            replace(saved);
            setEditing(null);
            toast({ title: 'Item saved' });
          }}
        />
      )}
      {removing && (
        <Modal
          open
          onClose={() => setRemoving(null)}
          title={`Remove ${removing.name}?`}
          footer={
            <>
              <Button onClick={() => setRemoving(null)}>Cancel</Button>
              <Button variant="danger" loading={busyId === removing.id} onClick={remove}>
                Remove item
              </Button>
            </>
          }
        >
          <p className="text-[13px]">
            {`It leaves this store at once and can't be ordered here. The product, its stock and its past orders stay in ${removing.stockOwner.name}.`}
          </p>
        </Modal>
      )}
    </div>
  );
}
