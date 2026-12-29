import { Heart, Lock } from 'lucide-react';
import { BagIcon } from './BagIcon.jsx';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { formatMoney } from '../../shared/lib/money.js';
import { useResource } from '../../shared/lib/useResource.js';
import { buyNowPath } from './checkoutModel.js';
import { getCommunity } from './contentApi.js';
import { Crumbs } from './Crumbs.jsx';
import { ProductGrid, Rating } from './ProductCard.jsx';
import { ProductImage } from './ProductImage.jsx';
import { ProductQuestions, ProductReviews } from './ProductCommunity.jsx';
import { QuantityStepper } from './QuantityStepper.jsx';
import { getRecentlyViewed, rememberProduct } from './recentlyViewed.js';
import { useStore, useStoreMeta } from './StoreContext.js';
import { BackToShop, StoreMessage } from './StoreStates.jsx';
import { getProduct, isMissing, listProducts, lookupProducts } from './storeApi.js';
import { storeFacts } from './storeFacts.js';
import { useAddToCart } from './useAddToCart.js';
import { toggleWishlist, useWishlist } from './wishlist.js';

function Gallery({ images, name }) {
  const [index, setIndex] = useState(0);
  const current = images[Math.min(index, images.length - 1)];
  return (
    <div className="min-w-0">
      <div
        className="n-stage"
        // The photo grows towards the pointer; touch screens keep it still.
        onMouseMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const img = event.currentTarget.querySelector('img');
          if (img)
            img.style.transformOrigin = `${((event.clientX - box.left) / box.width) * 100}% ${((event.clientY - box.top) / box.height) * 100}%`;
        }}
      >
        <ProductImage image={current} alt={current?.alt || name} eager />
      </div>
      {images.length > 1 && (
        <ul className="n-thumbs" aria-label="Product photos">
          {images.map((image, i) => (
            <li key={image.url}>
              <button
                type="button"
                onClick={() => setIndex(i)}
                aria-label={`Show photo ${i + 1} of ${images.length}`}
                aria-pressed={i === index}
              >
                <ProductImage image={image} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Links to the other variants of the product's family that this store shows. */
function Variants({ product, slug }) {
  const family = product.family;
  if (!family || family.variants.length < 2) return null;
  return (
    <div className="mt-6">
      <h2 className="mb-2 text-sm font-bold">{family.optionNames.join(' / ')}</h2>
      <ul
        className="flex flex-wrap gap-2.5"
        aria-label={`Choose ${family.optionNames.join(' and ')}`}
      >
        {family.variants.map((v) => {
          const label = family.optionNames.map((n) => v.options?.[n]).join(' / ');
          return (
            <li key={v.slug}>
              <Link
                to={`/store/${slug}/products/${v.slug}`}
                aria-current={v.slug === product.slug ? 'page' : undefined}
                className={`n-opt ${v.inStock ? '' : 's-muted line-through'}`}
              >
                {label}
                {!v.inStock && <span className="sr-only"> (sold out)</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Shelf({ id, title, accent, items }) {
  if (!items.length) return null;
  return (
    <section aria-labelledby={id} className="s-section">
      <div className="n-sec-head">
        <h2 id={id} className="s-head n-h2">
          {title} {accent && <em>{accent}</em>}
        </h2>
      </div>
      <ProductGrid products={items} label={[title, accent].filter(Boolean).join(' ')} />
    </section>
  );
}

function RecentlyViewed({ product }) {
  const { slug } = useStore();
  const slugs = getRecentlyViewed(slug)
    .filter((value) => value !== product.slug)
    .slice(0, 4);
  const recent = useResource(slugs.length ? `recent:${slug}:${slugs.join(',')}` : null, (signal) =>
    lookupProducts(slug, slugs, signal),
  );
  return <Shelf id="recent-heading" title="Recently viewed" items={recent.data?.items ?? []} />;
}

function Related({ product }) {
  const { slug } = useStore();
  const related = useResource(
    product.category ? `related:${slug}:${product.slug}` : null,
    (signal) => listProducts(slug, { category: product.category, pageSize: 5 }, signal),
  );
  const items = (related.data?.items ?? []).filter((p) => p.slug !== product.slug).slice(0, 4);
  return <Shelf id="related-heading" title="More in" accent={product.category} items={items} />;
}

function DeliveryDetails() {
  const { store } = useStore();
  const { options, freeDeliveryMin } = store.delivery;
  return (
    <>
      <ul className="n-dashed max-w-[640px]">
        {options.map((option) => (
          <li key={option.id} className="flex justify-between gap-4 !py-3">
            <span>
              <b>{option.label}</b>
              {option.eta && <span className="s-muted">, {option.eta}</span>}
            </span>
            <span className="font-bold tabular-nums">
              {formatMoney(option.fee, store.currency)}
            </span>
          </li>
        ))}
      </ul>
      {freeDeliveryMin && (
        <p className="s-muted mt-4">
          Free delivery on orders over {formatMoney(freeDeliveryMin, store.currency)}.
        </p>
      )}
    </>
  );
}

/** Arrow keys, Home and End move between tabs, as the tab pattern asks. */
function Tabs({ tabs }) {
  const [active, setActive] = useState(tabs[0].id);
  const current = tabs.some((tab) => tab.id === active) ? active : tabs[0].id;
  function onKeyDown(event) {
    const at = tabs.findIndex((tab) => tab.id === current);
    const to = {
      ArrowRight: (at + 1) % tabs.length,
      ArrowLeft: (at - 1 + tabs.length) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    setActive(tabs[to].id);
    event.currentTarget.querySelector(`#tab-${tabs[to].id}`)?.focus();
  }
  return (
    <div className="s-section">
      <div className="n-tabs" role="tablist" aria-label="About this product" onKeyDown={onKeyDown}>
        {tabs.map((tab) => (
          <button
            key={tab.id}
            id={`tab-${tab.id}`}
            type="button"
            role="tab"
            className="n-tab"
            aria-selected={tab.id === current}
            aria-controls={`panel-${tab.id}`}
            tabIndex={tab.id === current ? 0 : -1}
            onClick={() => setActive(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {tabs.map((tab) => (
        <div
          key={tab.id}
          id={`panel-${tab.id}`}
          role="tabpanel"
          aria-labelledby={`tab-${tab.id}`}
          className="max-w-[820px] py-6"
          hidden={tab.id !== current}
        >
          {tab.content}
        </div>
      ))}
    </div>
  );
}

/** True while the element is out of view, so the phone buy bar only appears when needed. */
function useOutOfView(ref) {
  const [away, setAway] = useState(false);
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(([entry]) => setAway(!entry.isIntersecting));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return away;
}

function ProductDetail({ product }) {
  const { store, slug, announce } = useStore();
  const wished = useWishlist(slug).includes(product.slug);
  const addToCart = useAddToCart();
  const [qty, setQty] = useState(1);
  const [notice, setNotice] = useState('');
  const buy = useRef(null);
  const barShown = useOutOfView(buy) && product.inStock;
  const community = useResource(`community:${slug}:${product.slug}`, (signal) =>
    getCommunity(slug, product.slug, signal),
  );
  useStoreMeta(`${product.name} | ${store.name}`, product.description || product.name);
  useEffect(() => rememberProduct(slug, product.slug), [slug, product.slug]);

  const add = () => setNotice(addToCart(product, qty));
  const money = (value) => formatMoney(value, product.currency);
  // Theme choices for the product page (E01B); without a theme everything shows, as before.
  const show = store.theme?.product ?? {
    showSku: true,
    showBrand: true,
    showDelivery: true,
    showVariants: true,
  };
  const eyebrow = [show.showBrand && product.brand, product.category].filter(Boolean).join(' · ');
  const rating = community.data?.rating;
  const questions = community.data?.questions ?? [];
  const count = (n) => (n > 0 ? ` (${n})` : '');
  const tabs = [
    product.description && {
      id: 'details',
      label: 'Description',
      content: (
        <p className="max-w-[68ch] whitespace-pre-line break-words leading-relaxed">
          {product.description}
        </p>
      ),
    },
    show.showDelivery &&
      store.delivery.options.length > 0 && {
        id: 'delivery',
        label: 'Delivery',
        content: <DeliveryDetails />,
      },
    // A store whose reviews are switched off answers without a rating.
    (community.status !== 'ready' || rating) && {
      id: 'reviews',
      label: `Reviews${count(rating?.count)}`,
      content: <ProductReviews community={community} />,
    },
    (community.status !== 'ready' || rating) && {
      id: 'questions',
      label: `Questions${count(questions.length)}`,
      content: <ProductQuestions community={community} productSlug={product.slug} />,
    },
  ].filter(Boolean);

  return (
    <div className="s-wrap pb-10">
      <Crumbs
        items={[
          { label: 'Home', to: `/store/${slug}` },
          { label: 'Shop', to: `/store/${slug}/products` },
          ...(product.category
            ? [
                {
                  label: product.category,
                  to: `/store/${slug}/products?category=${encodeURIComponent(product.category)}`,
                },
              ]
            : []),
          { label: product.name },
        ]}
      />
      <div className="n-pdp">
        <Gallery images={product.images} name={product.name} />
        <div className="min-w-0">
          {eyebrow && <p className="n-eyebrow">{eyebrow}</p>}
          <h1 className="s-head n-h1-page mt-2">{product.name}</h1>
          {rating?.count > 0 && (
            <div className="mt-2.5">
              <Rating rating={rating} />
            </div>
          )}
          <p className="n-price mt-4 !text-[32px]">{money(product.price)}</p>
          {product.description && (
            <p className="s-muted mt-4 line-clamp-5 break-words">{product.description}</p>
          )}
          <p
            className={`mt-4 text-[15px] font-bold ${product.inStock ? 'text-(--s-good)' : 'text-(--s-danger)'}`}
          >
            {product.inStock && <span aria-hidden="true">✓ </span>}
            {product.inStock ? 'In stock' : 'Sold out'}
          </p>
          {show.showVariants && <Variants product={product} slug={slug} />}
          <div ref={buy} className="mt-6 flex flex-wrap items-center gap-3">
            {product.inStock && <QuantityStepper value={qty} onChange={setQty} label="Quantity" />}
            <button
              type="button"
              className="s-btn min-w-[170px] flex-1"
              disabled={!product.inStock}
              onClick={add}
            >
              {product.inStock && <BagIcon size={18} aria-hidden="true" />}
              {product.inStock ? 'Add to cart' : 'Sold out'}
            </button>
            {product.inStock && (
              <Link
                to={buyNowPath(slug, product.slug, qty)}
                className="s-btn n-btn-amber min-w-[140px] flex-1"
              >
                Buy now
              </Link>
            )}
            <button
              type="button"
              className="s-icon-btn n-save"
              aria-label={`${wished ? 'Remove from' : 'Add to'} wishlist`}
              aria-pressed={wished}
              onClick={() => {
                const saved = toggleWishlist(slug, product.slug);
                announce(saved ? 'Added to wishlist.' : 'Removed from wishlist.');
              }}
            >
              <Heart size={20} fill={wished ? 'currentColor' : 'none'} aria-hidden="true" />
            </button>
          </div>
          {notice && (
            <p role="alert" className="mt-3 text-sm font-semibold text-(--s-danger)">
              {notice}
            </p>
          )}
          <ul className="n-trust" aria-label="Good to know">
            {storeFacts(store)
              .slice(0, 3)
              .map(({ id, icon: Icon, title, body }) => (
                <li key={id}>
                  <Icon size={19} aria-hidden="true" />
                  <span className="block">{title}</span>
                  <span className="s-muted block font-medium">{body}</span>
                </li>
              ))}
          </ul>
          <p className="s-muted flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
            <span className="inline-flex items-center gap-1.5">
              <Lock size={14} aria-hidden="true" /> The store checks price and stock again at
              checkout
            </span>
            {show.showSku && <span>Item code {product.sku}</span>}
          </p>
        </div>
      </div>
      {tabs.length > 0 && <Tabs tabs={tabs} />}
      <Related product={product} />
      <RecentlyViewed product={product} />
      {barShown && (
        <div className="n-buybar" data-on="">
          <div className="min-w-0 flex-1">
            <p className="font-bold tabular-nums">{money(product.price)}</p>
            <p className="s-muted truncate text-[13px]">{product.name}</p>
          </div>
          <button type="button" className="s-btn" onClick={add}>
            Add to cart
          </button>
        </div>
      )}
    </div>
  );
}

export function StoreProduct() {
  const { slug } = useStore();
  const { productSlug } = useParams();
  const { status, data, error, reload } = useResource(`product:${slug}:${productSlug}`, (signal) =>
    getProduct(slug, productSlug, signal),
  );
  if (status === 'loading')
    return (
      <div className="s-wrap" aria-busy="true">
        <div className="n-pdp pt-14">
          <div className="s-skel aspect-[1/0.92]" />
          <div className="grid content-start gap-4">
            <div className="s-skel h-10 w-3/4" />
            <div className="s-skel h-9 w-1/4" />
            <div className="s-skel mt-6 h-12 w-2/3" />
          </div>
        </div>
        <span className="sr-only" role="status">
          Loading product
        </span>
      </div>
    );
  if (status === 'error')
    return isMissing(error) ? (
      <StoreMessage title="This product isn't available" action={<BackToShop slug={slug} />}>
        <p>It may have sold through or been taken down.</p>
      </StoreMessage>
    ) : (
      <StoreMessage
        title="The product didn't load"
        action={
          <button type="button" className="s-btn-quiet" onClick={reload}>
            Try again
          </button>
        }
      />
    );
  return <ProductDetail key={data.product.slug} product={data.product} />;
}
