import { ImageIcon, Package } from 'lucide-react';
import { useState } from 'react';
import { describeAuthError } from '../auth/authErrors.js';
import { useMediaQuery } from '../../shared/lib/useMediaQuery.js';
import { useResource } from '../../shared/lib/useResource.js';
import { Badge } from '../../shared/ui/Badge.jsx';
import { Button } from '../../shared/ui/Button.jsx';
import { Card } from '../../shared/ui/Card.jsx';
import { SearchInput, Toggle } from '../../shared/ui/form.jsx';
import { Pagination } from '../../shared/ui/Pagination.jsx';
import { Segmented } from '../../shared/ui/Tabs.jsx';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states.jsx';
import { td, th, tr } from '../../shared/ui/table.js';
import { useToast } from '../../shared/ui/Toast.jsx';
import { checkboxClass, useDebounced, useStoreCatalog } from './storeCatalog.js';
import { BulkDialog } from './BulkDialog.jsx';
import { ProductStoreDialog } from './ProductStoreDialog.jsx';
import { formatMoney, listStoreProducts, updateStoreProduct } from './storefrontApi.js';

const FILTERS = [
  { value: '', label: 'All' },
  { value: 'visible', label: 'In store' },
  { value: 'hidden', label: 'Hidden' },
];

/** Brand and variant options, shown under the product name. */
function Details({ product }) {
  const parts = [
    product.brand,
    product.variant ? Object.values(product.variant.options ?? {}).join(' / ') : null,
  ].filter(Boolean);
  return parts.length ? (
    <div className="truncate text-xs text-muted">{parts.join(', ')}</div>
  ) : null;
}

function Thumb({ product }) {
  const image = product.images[0];
  return image ? (
    <img
      src={image.url}
      alt=""
      width={40}
      height={40}
      loading="lazy"
      className="size-10 shrink-0 rounded-lg bg-surface-2 object-cover"
    />
  ) : (
    <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-surface-2 text-subtle">
      <Package className="size-4" aria-hidden="true" />
    </span>
  );
}

/** Chooses which existing products appear in the store, with their address and photos. */
export function StoreProducts({ businessId, currency, canPublish, onChanged }) {
  const { toast } = useToast();
  const [search, setSearch] = useState('');
  const [visibility, setVisibility] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [selected, setSelected] = useState([]);
  const [bulk, setBulk] = useState(null);
  const catalog = useStoreCatalog(businessId);
  const query = useDebounced(search.trim(), 300);
  // Phones get a compact list so the in-store switch is never behind a horizontal scroll.
  const wide = useMediaQuery('(min-width: 768px)');
  const resource = useResource(
    `store-products:${businessId}:${visibility}:${query}:${page}`,
    (signal) => listStoreProducts(businessId, { search: query, visibility, page }, signal),
  );

  function replace(product) {
    resource.setData({
      ...resource.data,
      items: resource.data.items.map((p) => (p.id === product.id ? product : p)),
    });
    onChanged?.();
  }

  const pageIds = resource.status === 'ready' ? resource.data.items.map((p) => p.id) : [];
  const select = (id, on) =>
    setSelected((list) => (on ? [...list, id] : list.filter((value) => value !== id)));
  const selectPage = (on) =>
    setSelected((list) =>
      on ? [...new Set([...list, ...pageIds])] : list.filter((id) => !pageIds.includes(id)),
    );

  async function toggle(product, visible) {
    setBusyId(product.id);
    try {
      const { product: saved } = await updateStoreProduct(businessId, product.id, { visible });
      replace(saved);
      toast({
        title: visible ? `${saved.name} added to the store` : `${saved.name} hidden from the store`,
      });
    } catch (error) {
      toast({ title: describeAuthError(error).message, tone: 'error' });
    }
    setBusyId(null);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput
          value={search}
          onChange={(value) => {
            setSearch(value);
            setPage(1);
          }}
          label="Search products"
          placeholder="Search by name, SKU or category"
          className="sm:w-72"
        />
        <Segmented
          value={visibility}
          onChange={(value) => {
            setVisibility(value);
            setPage(1);
          }}
          options={FILTERS}
          label="Show products"
        />
      </div>

      {canPublish && selected.length > 0 && (
        <Card className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[13px]" role="status">
            {`${selected.length} selected`}
            <Button variant="ghost" size="xs" className="ml-2" onClick={() => setSelected([])}>
              Clear
            </Button>
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setBulk('assign')}>
              Add to collection or Page
            </Button>
            <Button size="sm" onClick={() => setBulk('publish')}>
              Show in store
            </Button>
            <Button size="sm" onClick={() => setBulk('unpublish')}>
              Hide
            </Button>
          </div>
        </Card>
      )}

      {resource.status === 'loading' && (
        <Card>
          <Skeleton className="m-5 h-48" />
        </Card>
      )}
      {resource.status === 'error' && (
        <Card>
          <ErrorState
            body="Products couldn't be loaded."
            action={<Button onClick={resource.reload}>Try again</Button>}
          />
        </Card>
      )}
      {resource.status === 'ready' && resource.data.items.length === 0 && (
        <Card>
          <EmptyState
            icon={<Package />}
            title={query || visibility ? 'No matching products' : 'No products yet'}
            body={
              query || visibility
                ? 'Try another search or filter.'
                : 'Add products on the Products page, then choose which ones appear here.'
            }
          />
        </Card>
      )}
      {resource.status === 'ready' && resource.data.items.length > 0 && (
        <Card className="overflow-hidden">
          {!wide ? (
            <ul
              className="m-0 list-none p-0"
              aria-label="Products and whether they appear in the store"
            >
              {resource.data.items.map((p) => (
                <li
                  key={p.id}
                  className="flex items-center gap-3 border-t border-line px-4 py-3 first:border-t-0"
                >
                  {canPublish && (
                    <input
                      type="checkbox"
                      className={checkboxClass}
                      aria-label={`Select ${p.name}`}
                      checked={selected.includes(p.id)}
                      onChange={(e) => select(p.id, e.target.checked)}
                    />
                  )}
                  <Thumb product={p} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium">{p.name}</div>
                    <Details product={p} />
                    <div className="tabular mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-muted">
                      <span>{formatMoney(p.price, currency)}</span>
                      {p.stockQty === 0 ? (
                        <span className="text-danger">Sold out</span>
                      ) : (
                        <span>{p.stockQty} in stock</span>
                      )}
                      {p.status !== 'active' && <Badge>Inactive</Badge>}
                    </div>
                  </div>
                  {canPublish && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Edit ${p.name}`}
                      onClick={() => setEditing(p)}
                    >
                      <ImageIcon aria-hidden="true" />
                    </Button>
                  )}
                  <Toggle
                    label={`Show ${p.name} in the store`}
                    checked={p.visible}
                    disabled={
                      !canPublish || busyId === p.id || (!p.visible && p.status !== 'active')
                    }
                    onChange={(next) => toggle(p, next)}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <caption className="sr-only">Products and whether they appear in the store</caption>
                <thead>
                  <tr>
                    {canPublish && (
                      <th className={`${th} w-10`}>
                        <input
                          type="checkbox"
                          className={checkboxClass}
                          aria-label="Select all products on this page"
                          checked={
                            pageIds.length > 0 && pageIds.every((id) => selected.includes(id))
                          }
                          onChange={(e) => selectPage(e.target.checked)}
                        />
                      </th>
                    )}
                    <th className={th}>Product</th>
                    <th className={`${th} text-right`}>Price</th>
                    <th className={`${th} text-right`}>Stock</th>
                    <th className={th}>Address</th>
                    <th className={th}>In store</th>
                    {canPublish && (
                      <th className={th}>
                        <span className="sr-only">Actions</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {resource.data.items.map((p) => (
                    <tr key={p.id} className={tr}>
                      {canPublish && (
                        <td className={td}>
                          <input
                            type="checkbox"
                            className={checkboxClass}
                            aria-label={`Select ${p.name}`}
                            checked={selected.includes(p.id)}
                            onChange={(e) => select(p.id, e.target.checked)}
                          />
                        </td>
                      )}
                      <td className={td}>
                        <div className="flex items-center gap-3">
                          <Thumb product={p} />
                          <div className="min-w-0">
                            <div className="max-w-[260px] truncate font-medium">{p.name}</div>
                            <div className="text-xs text-muted">{p.sku}</div>
                            <Details product={p} />
                          </div>
                          {p.status !== 'active' && <Badge>Inactive</Badge>}
                        </div>
                      </td>
                      <td className={`${td} tabular text-right`}>
                        {formatMoney(p.price, currency)}
                      </td>
                      <td className={`${td} tabular text-right`}>
                        {p.stockQty === 0 ? (
                          <span className="text-danger">Sold out</span>
                        ) : (
                          p.stockQty
                        )}
                      </td>
                      <td className={`${td} max-w-[200px] truncate text-muted`}>{p.slug ?? '—'}</td>
                      <td className={td}>
                        <Toggle
                          label={`Show ${p.name} in the store`}
                          checked={p.visible}
                          disabled={
                            !canPublish || busyId === p.id || (!p.visible && p.status !== 'active')
                          }
                          onChange={(next) => toggle(p, next)}
                        />
                      </td>
                      {canPublish && (
                        <td className={`${td} text-right`}>
                          <Button size="xs" onClick={() => setEditing(p)}>
                            Edit
                          </Button>
                        </td>
                      )}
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
              noun="products"
            />
          </div>
        </Card>
      )}

      {editing && (
        <ProductStoreDialog
          businessId={businessId}
          product={editing}
          catalog={catalog}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            replace(saved);
            setEditing(null);
            toast({ title: 'Product saved' });
          }}
        />
      )}
      {bulk && (
        <BulkDialog
          businessId={businessId}
          action={bulk}
          catalog={catalog}
          items={selected.map((productId) => ({ productId }))}
          onClose={() => setBulk(null)}
          onDone={(results) => {
            const done = results.filter((r) => r.ok).length;
            setBulk(null);
            setSelected([]);
            resource.reload();
            onChanged?.();
            toast({ title: `${done} ${done === 1 ? 'product' : 'products'} updated` });
          }}
        />
      )}
    </div>
  );
}
