import {
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  List,
  SearchX,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { formatMoney } from '../../shared/lib/money.js';
import { useFocusTrap } from '../../shared/lib/useFocusTrap.js';
import { useResource } from '../../shared/lib/useResource.js';
import { Crumbs } from './Crumbs.jsx';
import { ProductGrid, ProductGridSkeleton } from './ProductCard.jsx';
import { useStore, useStoreMeta } from './StoreContext.js';
import { PAGE_SIZE, SORTS, listProducts } from './storeApi.js';
import { useFacets } from './useFacets.js';
import { usePaneScroll } from './usePaneScroll.js';

/** Highest price to show, applied shortly after the slider stops moving. */
function PriceFilter({ limit, value, currency, onChange }) {
  const [moving, setMoving] = useState(null);
  const timer = useRef(null);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const current = Math.min(limit, moving ?? (Number(value) || limit));
  return (
    <div className="n-f-group">
      <div className="flex items-center justify-between gap-3">
        <h3 className="n-f-title flex-1">
          <span id="price-label">Max price</span>
        </h3>
        <span className="n-pill">{formatMoney(current, currency)}</span>
      </div>
      <input
        type="range"
        className="n-range"
        aria-labelledby="price-label"
        aria-valuetext={formatMoney(current, currency)}
        min="0"
        max={limit}
        step="1"
        value={current}
        style={{ '--fill': `${(current / limit) * 100}%` }}
        onChange={(event) => {
          const next = Number(event.target.value);
          setMoving(next);
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => {
            setMoving(null);
            onChange(next >= limit ? '' : String(next));
          }, 400);
        }}
      />
      <div className="s-muted flex justify-between text-[13px] font-semibold" aria-hidden="true">
        <span>{formatMoney(0, currency)}</span>
        <span>{formatMoney(limit, currency)}</span>
      </div>
    </div>
  );
}

const Count = ({ value }) => (value ? <span className="n-f-count">{value}</span> : null);

function Filters({ filters, facets, active, update, catHref, clearHref, sheet, onClose, total }) {
  const { store } = useStore();
  const ref = useFocusTrap(sheet, onClose);
  const { category, brand, maxPrice, inStock } = filters;
  const brands =
    brand && !facets.brands.some((b) => b.name === brand)
      ? [{ name: brand }, ...facets.brands]
      : facets.brands;
  const limit = Math.max(facets.maxPrice, Number(maxPrice) || 0);
  const dialog = sheet
    ? { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Filters', tabIndex: -1 }
    : {};
  return (
    <aside
      ref={ref}
      id="filters"
      className="n-panel n-filters"
      data-sheet={sheet || undefined}
      {...(sheet ? dialog : { 'aria-label': 'Filters' })}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="s-head n-h3">Filters</h2>
          <p className="s-muted text-sm">Refine your results</p>
        </div>
        {active > 0 && <span className="n-pill">{active} active</span>}
        {sheet && (
          <button type="button" className="s-icon-btn" onClick={onClose} aria-label="Close filters">
            <X size={20} aria-hidden="true" />
          </button>
        )}
      </div>
      {facets.categories.length > 0 && (
        <nav aria-label="Categories" className="n-f-group">
          <h3 className="n-f-title">Category</h3>
          <ul className="n-f-list">
            {[{ name: '' }, ...facets.categories].map(({ name, count }) => (
              <li key={name || 'all'}>
                <Link
                  to={catHref(name)}
                  aria-current={name === category ? 'page' : undefined}
                  aria-label={name || 'All products'}
                  className="n-f-opt"
                >
                  <i className="n-mark-box" aria-hidden="true" />
                  <span>{name || 'All products'}</span>
                  <Count value={count} />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {brands.length > 0 && (
        <fieldset className="n-f-group">
          <legend className="sr-only">Brand</legend>
          <h3 className="n-f-title" aria-hidden="true">
            Brand
          </h3>
          <div className="n-f-list">
            {[{ name: '' }, ...brands].map(({ name, count }) => (
              <label key={name || 'any'} className="n-f-opt">
                <input
                  type="radio"
                  name="brand"
                  aria-label={name || 'Any brand'}
                  checked={name === brand}
                  onChange={() => update({ brand: name })}
                />
                <span>{name || 'Any brand'}</span>
                <Count value={count} />
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {limit > 0 && (
        <PriceFilter
          limit={limit}
          value={maxPrice}
          currency={store.currency}
          onChange={(value) => update({ maxPrice: value })}
        />
      )}
      <div className="n-f-group">
        <h3 className="n-f-title">Availability</h3>
        <div className="n-f-list">
          <label className="n-f-opt">
            <input
              type="checkbox"
              checked={inStock}
              onChange={(event) => update({ inStock: event.target.checked ? 'true' : '' })}
            />
            <span>In stock</span>
          </label>
        </div>
      </div>
      {(sheet || active > 0) && (
        <div className="mt-5 grid gap-3">
          {sheet && (
            <button type="button" className="s-btn" onClick={onClose}>
              Show {total} {total === 1 ? 'result' : 'results'}
            </button>
          )}
          {active > 0 && (
            <Link to={clearHref} className="s-btn-quiet">
              Clear all
            </Link>
          )}
        </div>
      )}
    </aside>
  );
}

/** Page numbers around the current one, always with the first and last. */
function pageNumbers(page, pages) {
  const near = [1, page - 1, page, page + 1, pages].filter((n) => n >= 1 && n <= pages);
  return [...new Set(near)].sort((a, b) => a - b);
}

function Pages({ page, pages, update }) {
  if (pages <= 1) return null;
  const go = (n) => update({ page: n > 1 ? String(n) : '' });
  const numbers = pageNumbers(page, pages);
  return (
    <nav aria-label="Pages" className="mt-4 flex flex-wrap items-center justify-center gap-2">
      <button
        type="button"
        className="s-btn-quiet n-btn-sm"
        disabled={page <= 1}
        onClick={() => go(page - 1)}
      >
        <ChevronLeft size={16} aria-hidden="true" /> Previous
      </button>
      {numbers.map((n, i) => (
        <span key={n} className="flex items-center gap-2">
          {i > 0 && n - numbers[i - 1] > 1 && <span aria-hidden="true">…</span>}
          <button
            type="button"
            className="n-opt"
            aria-label={`Page ${n}`}
            aria-current={n === page ? 'page' : undefined}
            onClick={() => go(n)}
          >
            {n}
          </button>
        </span>
      ))}
      <button
        type="button"
        className="s-btn-quiet n-btn-sm"
        disabled={page >= pages}
        onClick={() => go(page + 1)}
      >
        Next <ChevronRight size={16} aria-hidden="true" />
      </button>
    </nav>
  );
}

/** Filters live in the URL (q, category, sort, page) so Back, refresh and shared links all work. */
export function StoreCatalog() {
  const { store, slug } = useStore();
  const facets = useFacets(store, slug);
  const [params, setParams] = useSearchParams();
  const [sheet, setSheet] = useState(false);
  const q = params.get('q')?.trim().slice(0, 80) ?? '';
  const category = params.get('category') ?? '';
  const brand = params.get('brand') ?? '';
  const maxPrice = params.get('maxPrice') ?? '';
  const inStock = params.get('inStock') === 'true';
  const view = params.get('view') === 'list' ? 'list' : 'grid';
  // Theme links open a collection inside the same catalog (Commerce 2.2 E01B).
  const collectionSlug = params.get('collection') ?? '';
  const collection = (store.collections ?? []).find((c) => c.slug === collectionSlug) ?? null;
  const sort = SORTS.some((s) => s.value === params.get('sort')) ? params.get('sort') : 'newest';
  const page = Math.min(200, Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1));

  const heading = q ? `Results for “${q}”` : category || collection?.name || 'All products';
  useStoreMeta(
    `${heading} | ${store.name}`,
    `Shop ${category || 'all products'} at ${store.name}.`,
  );

  const key = JSON.stringify([
    slug,
    q,
    category,
    collection?.slug,
    brand,
    maxPrice,
    inStock,
    sort,
    page,
  ]);
  const { status, data, reload } = useResource(key, (signal) =>
    listProducts(
      slug,
      {
        search: q,
        category,
        collection: collection?.slug,
        brand,
        maxPrice: maxPrice ? Number(maxPrice) : undefined,
        inStock,
        sort,
        page,
      },
      signal,
    ),
  );

  const pane = usePaneScroll(status === 'ready');

  function update(changes) {
    const next = new URLSearchParams(params);
    for (const [name, value] of Object.entries(changes)) {
      if (value) next.set(name, value);
      else next.delete(name);
    }
    // Any filter change starts again from the first page.
    if (!('page' in changes)) next.delete('page');
    setParams(next, { preventScrollReset: !('page' in changes) });
  }

  const chips = [
    q && ['q', `“${q}”`],
    category && ['category', category],
    collection && ['collection', collection.name],
    brand && ['brand', brand],
    maxPrice && ['maxPrice', `Up to ${formatMoney(maxPrice, store.currency)}`],
    inStock && ['inStock', 'In stock'],
  ].filter(Boolean);
  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const base = `/store/${slug}/products`;
  const catHref = (value) => {
    const next = new URLSearchParams();
    if (value) next.set('category', value);
    if (sort !== 'newest') next.set('sort', sort);
    return `${base}${next.size ? `?${next}` : ''}`;
  };
  const panel = {
    filters: { category, brand, maxPrice, inStock },
    facets,
    active: chips.length,
    update,
    catHref,
    clearHref: base,
    total,
  };

  return (
    <div className="s-wrap n-listing">
      <div className="n-with-side">
        {sheet && <div className="s-scrim" aria-hidden="true" onClick={() => setSheet(false)} />}
        <Filters
          key={sheet ? 'sheet' : 'side'}
          {...panel}
          sheet={sheet}
          onClose={() => setSheet(false)}
        />
        <div ref={pane} className="n-results">
          <Crumbs
            items={[
              { label: 'Home', to: `/store/${slug}` },
              category || collection || q ? { label: 'Shop', to: base } : { label: 'Shop' },
              ...(category || collection ? [{ label: category || collection.name }] : []),
            ]}
          />
          <div className="n-toolbar">
            <div className="n-list-title">
              <h1 className="s-head n-h1-page">{heading}</h1>
              <p className="s-muted mt-1" aria-live="polite">
                {status === 'ready' ? `${total} ${total === 1 ? 'product' : 'products'}` : '\u00a0'}
              </p>
            </div>
            <button
              type="button"
              className="s-btn-quiet n-only-small"
              onClick={() => setSheet(true)}
              aria-haspopup="dialog"
            >
              <SlidersHorizontal size={18} aria-hidden="true" />
              Filters
              {chips.length > 0 && <span className="n-f-count">{chips.length}</span>}
            </button>
            <label className="n-sort">
              <span className="shrink-0 text-sm font-bold">
                Sort<span className="sr-only"> by</span>
              </span>
              <select
                className="s-field"
                value={sort}
                onChange={(event) =>
                  update({ sort: event.target.value === 'newest' ? '' : event.target.value })
                }
              >
                {SORTS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="n-view max-[760px]:hidden" role="group" aria-label="Product layout">
              <button
                type="button"
                aria-label="Grid view"
                aria-pressed={view === 'grid'}
                onClick={() => update({ view: '' })}
              >
                <LayoutGrid size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="List view"
                aria-pressed={view === 'list'}
                onClick={() => update({ view: 'list' })}
              >
                <List size={18} aria-hidden="true" />
              </button>
            </div>
          </div>
          {(chips.length > 0 || sort !== 'newest') && (
            <div className="mb-5 flex flex-wrap items-center gap-2.5">
              {chips.map(([name, label]) => (
                <button
                  key={name}
                  type="button"
                  className="n-chip"
                  aria-label={`Remove filter ${label}`}
                  onClick={() => update({ [name]: '' })}
                >
                  {label}
                  <X size={14} aria-hidden="true" />
                </button>
              ))}
              <Link to={base} className="s-link inline-flex min-h-11 items-center text-sm">
                Clear filters
              </Link>
            </div>
          )}

          {status === 'loading' && <ProductGridSkeleton />}
          {status === 'error' && (
            <p className="s-muted py-10">
              Products didn&apos;t load.{' '}
              <button type="button" className="s-link" onClick={reload}>
                Try again
              </button>
            </p>
          )}
          {status === 'ready' && data.items.length === 0 && (
            <div className="n-empty">
              <span className="n-round">
                <SearchX size={30} aria-hidden="true" />
              </span>
              <p className="s-head text-2xl">No products match</p>
              <p className="s-muted mt-2">
                {chips.length
                  ? 'Try another search or category.'
                  : 'New products are on their way.'}
              </p>
            </div>
          )}
          {status === 'ready' && data.items.length > 0 && (
            <>
              <ProductGrid products={data.items} label={heading} view={view} />
              {pages > 1 && (
                <p className="s-muted mt-8 text-center text-sm font-semibold">
                  Showing {(page - 1) * PAGE_SIZE + 1} to {Math.min(total, page * PAGE_SIZE)} of{' '}
                  {total}
                </p>
              )}
              <Pages page={page} pages={pages} update={update} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
