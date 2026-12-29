import {
  ArrowRight,
  Banknote,
  CreditCard,
  Gift,
  Leaf,
  MessageCircle,
  PackageCheck,
  RefreshCw,
  ShieldCheck,
  Star,
  Truck,
} from 'lucide-react';
import { useState } from 'react';
import { formatMoney } from '../../shared/lib/money.js';
import { NewsletterForm } from './NewsletterForm.jsx';
import { ProductGrid, ProductGridSkeleton } from './ProductCard.jsx';
import { ReviewCard } from './Reviews.jsx';
import { SaleClock } from './SaleClock.jsx';
import { useStore } from './StoreContext.js';
import { POLICIES } from './storeApi.js';
import { storeFacts, takesCash } from './storeFacts.js';
import { FOCUS_CLASS } from './theme.js';
import { ThemeLink } from './ThemeLink.jsx';
import { useFacets } from './useFacets.js';

/**
 * Commerce 2.2 E01B: the home page arranged from the published theme's sections, in the NOVARA
 * design. Every block reads resolved, server-validated data: copy is plain text, links are store
 * paths or https addresses, and product blocks list live catalog items (price, stock and grants
 * included). A store without a theme shows the same blocks from its settings (StoreHome.jsx).
 */

const BENEFIT_ICONS = {
  truck: Truck,
  shield: ShieldCheck,
  refresh: RefreshCw,
  chat: MessageCircle,
  leaf: Leaf,
  gift: Gift,
  card: CreditCard,
  star: Star,
};

/** Desktop and mobile crops with the owner's focal point. */
function ThemeImage({ image, eager = false }) {
  const { t } = useStore();
  const focus = FOCUS_CLASS[image.focus] ?? 'object-center';
  return (
    <picture>
      {image.mobile && (
        <source
          media="(max-width: 767px)"
          srcSet={image.mobile.url}
          width={image.mobile.width}
          height={image.mobile.height}
        />
      )}
      <img
        src={image.url}
        alt={t(image.alt)}
        width={image.width}
        height={image.height}
        loading={eager ? 'eager' : 'lazy'}
        fetchPriority={eager ? 'high' : undefined}
        decoding="async"
        className={focus}
      />
    </picture>
  );
}

function SectionHeading({ id, title, body, action, accent }) {
  const { t } = useStore();
  const text = t(title);
  if (!text && !action && !t(body)) return null;
  return (
    <div className="n-sec-head">
      <div className="min-w-0">
        {text && (
          <h2 id={id} className="s-head n-h2">
            {accent ? <Accented text={text} mark={accent} /> : text}
          </h2>
        )}
        {t(body) && <p className="whitespace-pre-line">{t(body)}</p>}
      </div>
      {action}
    </div>
  );
}

const ViewAll = ({ link, children = 'View all' }) => (
  <ThemeLink link={link} className="n-arrow">
    {children} <ArrowRight size={17} aria-hidden="true" />
  </ThemeLink>
);

/** The reference picks out a word in its headlines: accent italics (em) or a wavy line (squig). */
function Accented({ text, mark = 'em' }) {
  const words = text.trim().split(/\s+/);
  if (words.length < 2) return text;
  const last = words.pop();
  return (
    <>
      {words.join(' ')} {mark === 'em' ? <em>{last}</em> : <span className="n-squig">{last}</span>}
    </>
  );
}

function Hero({ section, first }) {
  const { store, t } = useStore();
  const [index, setIndex] = useState(0);
  const slides = section.slides;
  const slide = slides[Math.min(index, slides.length - 1)];
  // The first slide of the first hero falls back to the store's own hero settings.
  const useStoreDefaults = first && index === 0;
  const title = t(slide.title) || (useStoreDefaults ? store.heroTitle || store.name : '');
  const tagline = t(store.theme?.brand.tagline) || store.tagline;
  const ownBody = t(slide.body) || (useStoreDefaults ? store.heroBody : '');
  const body = ownBody || (useStoreDefaults ? tagline : '');
  const fallbackImage =
    useStoreDefaults && store.hero ? { ...store.hero, alt: {}, focus: 'center' } : null;
  const image = slide.image ?? fallbackImage;
  const headingId = `hero-${section.id}`;
  const Heading = first ? 'h1' : 'h2';
  const facts = storeFacts(store).filter((fact) => fact.id !== 'returns');

  return (
    <section
      aria-roledescription={slides.length > 1 ? 'carousel' : undefined}
      aria-labelledby={title ? headingId : undefined}
      className={`s-wrap ${first ? 's-hero-reveal' : 's-section'}`}
    >
      <div className="n-hero">
        {image && (
          <div className="n-hero-photo">
            <ThemeImage image={image} eager={first} />
          </div>
        )}
        <div className="n-hero-in" aria-live={slides.length > 1 ? 'polite' : undefined}>
          {first && ownBody && tagline && <p className="n-tag mb-4">{tagline}</p>}
          {title && (
            <Heading id={headingId} className="s-head n-hero-title">
              <Accented text={title} />
            </Heading>
          )}
          {body && <p className="n-hero-body">{body}</p>}
          {first && takesCash(store) && (
            <p className="n-hand" aria-hidden="true">
              pay when it reaches you ↓
            </p>
          )}
          <div className="mt-6 flex flex-wrap gap-3">
            {slide.cta ? (
              <ThemeLink link={slide.cta.link} className="s-btn n-btn-amber">
                {t(slide.cta.label)}
              </ThemeLink>
            ) : (
              useStoreDefaults && (
                <ThemeLink link={{ to: '/products' }} className="s-btn n-btn-amber">
                  Shop all products
                </ThemeLink>
              )
            )}
            {first && (
              <ThemeLink link={{ to: '/orders/track' }} className="s-btn-quiet">
                Track an order
              </ThemeLink>
            )}
          </div>
          {first && (
            <dl className="n-hero-facts">
              {facts.map((fact) => (
                <div key={fact.id}>
                  <dt>{fact.title}</dt>
                  <dd>{fact.body}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        {slides.length > 1 && (
          <div className="n-dots" role="group" aria-label="Slides">
            {slides.map((entry, i) => (
              <button
                key={entry.id}
                type="button"
                aria-label={`Slide ${i + 1} of ${slides.length}`}
                aria-current={i === index ? 'true' : undefined}
                onClick={() => setIndex(i)}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function Tile({ link, image, label, count }) {
  return (
    <li className="min-w-0">
      <ThemeLink link={link} className="n-cat">
        {image}
        <span className="n-cat-label">
          <b>{label}</b>
          {count > 0 && (
            <span>
              {count} {count === 1 ? 'product' : 'products'}
            </span>
          )}
        </span>
      </ThemeLink>
    </li>
  );
}

function CategoryTiles({ section }) {
  const { store, slug, t } = useStore();
  const facets = useFacets(store, slug);
  const headingId = `tiles-${section.id}`;
  const chosen = section.tiles.length > 0;
  if (!chosen && facets.categories.length === 0) return null;
  return (
    <section aria-labelledby={headingId} className="s-wrap s-section">
      <SectionHeading
        id={headingId}
        accent="squig"
        title={section.title}
        action={!chosen && <ViewAll link={{ to: '/products' }}>All products</ViewAll>}
      />
      <ul className="n-cats">
        {chosen
          ? section.tiles.map((tile) => (
              <Tile
                key={tile.id}
                link={tile.link}
                label={t(tile.label)}
                count={facets.categories.find((c) => c.name === t(tile.label))?.count}
                image={tile.image && <ThemeImage image={tile.image} />}
              />
            ))
          : facets.categories
              .slice(0, 8)
              .map(({ name, count, image }) => (
                <Tile
                  key={name}
                  link={{ to: `/products?category=${encodeURIComponent(name)}` }}
                  label={name}
                  count={count}
                  image={
                    image && (
                      <img
                        src={image.url}
                        alt=""
                        width={image.width}
                        height={image.height}
                        loading="lazy"
                        decoding="async"
                      />
                    )
                  }
                />
              ))}
      </ul>
    </section>
  );
}

function ProductCollection({ section }) {
  const { preview, t } = useStore();
  const headingId = `products-${section.id}`;
  // The store without a theme loads this block itself; themed blocks arrive with their items.
  const { status = 'ready', items = [], onRetry, emptyText } = section;
  // Customers never see an empty theme block; the owner sees why it is empty in the preview.
  if (status === 'ready' && !items.length && !preview && !emptyText) return null;
  return (
    <section aria-labelledby={headingId} className="s-wrap s-section">
      <SectionHeading
        id={headingId}
        accent="em"
        title={section.title}
        action={section.viewAll && <ViewAll link={section.viewAll} />}
      />
      {status === 'loading' && <ProductGridSkeleton count={4} />}
      {status === 'error' && (
        <p className="s-muted">
          Products didn&apos;t load.{' '}
          <button type="button" className="s-link" onClick={onRetry}>
            Try again
          </button>
        </p>
      )}
      {status === 'ready' &&
        (items.length ? (
          <ProductGrid products={items} label={t(section.title) || 'Products'} />
        ) : (
          <p className="s-muted n-empty">
            {emptyText ??
              'No products match this block right now. Customers will not see it until it has items.'}
          </p>
        ))}
    </section>
  );
}

function Promo({ section }) {
  const { t } = useStore();
  const body = t(section.body);
  return (
    <div className="n-promo" data-tone={section.tone} data-photo={section.image ? '' : undefined}>
      {section.image && <ThemeImage image={section.image} />}
      <div className="n-promo-in">
        <h2 className="s-head text-[26px]">{t(section.title)}</h2>
        {body && <p className="mt-2 max-w-[52ch] whitespace-pre-line">{body}</p>}
        {section.cta && (
          <ThemeLink link={section.cta.link} className="s-btn n-btn-amber n-btn-sm mt-4">
            {t(section.cta.label)}
          </ThemeLink>
        )}
      </div>
    </div>
  );
}

function BenefitRow({ items }) {
  return (
    <ul className="n-benefits">
      {items.map(({ id, icon: Icon, title, body }) => (
        <li key={id} className="n-benefit">
          <span className="n-benefit-icon" aria-hidden="true">
            <Icon size={22} />
          </span>
          <div className="min-w-0">
            <b>{title}</b>
            {body && <p>{body}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}

function Benefits({ section }) {
  const { t } = useStore();
  const headingId = `benefits-${section.id}`;
  return (
    <section aria-labelledby={headingId} className="s-wrap s-section">
      <SectionHeading id={headingId} title={section.title} />
      <BenefitRow
        items={section.items.map((item) => ({
          id: item.id,
          icon: BENEFIT_ICONS[item.icon] ?? Star,
          title: t(item.title),
          body: t(item.body),
        }))}
      />
    </section>
  );
}

function Gallery({ section }) {
  const headingId = `gallery-${section.id}`;
  return (
    <section aria-labelledby={headingId} className="s-wrap s-section">
      <SectionHeading id={headingId} title={section.title} />
      <ul className="n-gallery">
        {section.images.map((entry) => (
          <li key={entry.id}>
            {entry.link ? (
              <ThemeLink link={entry.link} className="block">
                <ThemeImage image={entry.image} />
              </ThemeLink>
            ) : (
              <ThemeImage image={entry.image} />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Delivery({ section }) {
  const { store, t } = useStore();
  const { options, freeDeliveryMin } = store.delivery;
  if (!options.length) return null;
  const headingId = `delivery-${section.id}`;
  const items = options.map((option) => ({
    id: option.id,
    icon: PackageCheck,
    title: option.label,
    body: [formatMoney(option.fee, store.currency), option.eta].filter(Boolean).join(', '),
  }));
  if (freeDeliveryMin)
    items.push({
      id: 'free',
      icon: Truck,
      title: 'Free delivery',
      body: `On orders over ${formatMoney(freeDeliveryMin, store.currency)}`,
    });
  if (takesCash(store))
    items.push({
      id: 'cod',
      icon: Banknote,
      title: 'Cash on delivery',
      body: 'Pay when your order arrives',
    });
  return (
    <section aria-labelledby={headingId} className="s-wrap s-section">
      <SectionHeading
        id={headingId}
        title={t(section.title) ? section.title : { en: 'Delivery' }}
      />
      <BenefitRow items={items} />
    </section>
  );
}

function Contact({ section }) {
  const { store, t } = useStore();
  const { email, phone, address } = store.contact;
  const lines = [
    section.showPhone && phone && (
      <a key="phone" href={`tel:${phone.replace(/[^\d+]/g, '')}`} className="s-link">
        {phone}
      </a>
    ),
    section.showEmail && email && (
      <a key="email" href={`mailto:${email}`} className="s-link break-all">
        {email}
      </a>
    ),
    section.showAddress && address && (
      <span key="address" className="whitespace-pre-line">
        {address}
      </span>
    ),
  ].filter(Boolean);
  const body = t(section.body);
  if (!lines.length && !body) return null;
  const headingId = `contact-${section.id}`;
  return (
    <section aria-labelledby={headingId} className="s-wrap s-section">
      <SectionHeading
        id={headingId}
        title={t(section.title) ? section.title : { en: 'Contact' }}
        body={section.body}
      />
      {lines.length > 0 && <div className="n-panel grid gap-3 text-lg">{lines}</div>}
    </section>
  );
}

function Policies({ section }) {
  const { store, t } = useStore();
  const overrides = store.theme?.content.policies ?? {};
  const pages = section.pages.filter((key) => store.policies[key] || t(overrides[key]));
  if (!pages.length) return null;
  const headingId = `policies-${section.id}`;
  return (
    <section aria-labelledby={headingId} className="s-wrap s-section">
      <SectionHeading id={headingId} title={section.title} />
      <ul className="flex flex-wrap gap-3">
        {pages.map((key) => (
          <li key={key}>
            <ThemeLink link={{ to: `/pages/${key}` }} className="s-btn-quiet">
              {POLICIES[key]}
            </ThemeLink>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ReviewsSection({ section }) {
  const { store, t } = useStore();
  const headingId = `${section.id}-heading`;
  return (
    <section aria-labelledby={headingId} className="s-wrap s-section">
      <SectionHeading id={headingId} accent="em" title={section.title ?? {}} />
      <ul className="n-notes" aria-label={t(section.title) || 'Reviews'}>
        {section.items.map((review) => (
          <li key={review.id} className="min-w-0">
            <div className="n-note">
              <ReviewCard review={review} store={store.name} quote />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Newsletter({ section }) {
  const { t } = useStore();
  const headingId = `${section.id}-heading`;
  return (
    <section aria-labelledby={headingId} className="s-wrap pb-2.5">
      <div className="n-news">
        <h2 id={headingId} className="s-head n-h2">
          {t(section.title)}
        </h2>
        {t(section.body) && (
          <p className="s-muted mt-2 max-w-[54ch] text-[16.5px]">{t(section.body)}</p>
        )}
        <div className="mt-5">
          <NewsletterForm />
        </div>
      </div>
    </section>
  );
}

function offerText(offer, currency) {
  const saving =
    offer.kind === 'free_delivery'
      ? 'Free delivery'
      : offer.kind === 'percent'
        ? `${Number(offer.percent)}% off`
        : `${formatMoney(offer.amount, currency)} off`;
  const on = offer.kind === 'free_delivery' || offer.everything ? '' : ' selected items';
  const from = offer.minSpend ? ` when you spend ${formatMoney(offer.minSpend, currency)}` : '';
  return `${saving}${on}${from}`;
}

/** Running promotions from the server; checkout applies the same ones. */
function Sale({ section }) {
  const { store, t } = useStore();
  const headingId = `${section.id}-heading`;
  const ends = section.offers
    .map((offer) => offer.endsAt)
    .filter(Boolean)
    .sort()[0];
  return (
    <section aria-labelledby={headingId} className="s-wrap pb-2.5">
      <div className="n-sale">
        <div className="n-sec-head">
          <div className="min-w-0">
            <h2 id={headingId} className="s-head n-h2">
              {t(section.title) || 'On sale now'}
            </h2>
            {t(section.body) && <p className="whitespace-pre-line">{t(section.body)}</p>}
          </div>
          {ends && section.serverTime && (
            <SaleClock key={ends} endsAt={ends} serverTime={section.serverTime} />
          )}
        </div>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Offers">
          {section.offers.map((offer) => (
            <li key={offer.name} className="min-w-0">
              <div className="n-offer">
                <p className="break-words text-sm font-bold">{offer.name}</p>
                <p className="s-head mt-1 text-[21px]">{offerText(offer, store.currency)}</p>
                {offer.endsAt && (
                  <p className="mt-2 text-sm">
                    Until{' '}
                    <time dateTime={offer.endsAt}>
                      {new Date(offer.endsAt).toLocaleString('en-GB', {
                        day: 'numeric',
                        month: 'long',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </time>
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-5 text-sm">Applied for you at checkout.</p>
      </div>
    </section>
  );
}

const RENDERERS = {
  sale: Sale,
  reviews: ReviewsSection,
  newsletter: Newsletter,
  hero: Hero,
  categoryTiles: CategoryTiles,
  productCollection: ProductCollection,
  benefits: Benefits,
  gallery: Gallery,
  delivery: Delivery,
  contact: Contact,
  policies: Policies,
};

/** Two promos in a row share one line, as in the reference. */
function rows(sections) {
  const result = [];
  for (const section of sections) {
    const last = result.at(-1);
    if (section.type === 'promo' && last?.type === 'promo' && last.promos.length < 2)
      last.promos.push(section);
    else if (section.type === 'promo') result.push({ type: 'promo', promos: [section] });
    else result.push(section);
  }
  return result;
}

export function ThemeSections({ sections }) {
  return rows(sections).map((section, index) => {
    if (section.type === 'promo') {
      const { promos } = section;
      return (
        <div key={promos[0].id} className="s-wrap s-section">
          <div className="n-promos" data-pair={promos.length > 1 ? '' : undefined}>
            {promos.map((promo) => (
              <section key={promo.id} data-section-id={promo.id} className="min-w-0">
                <Promo section={promo} />
              </section>
            ))}
          </div>
        </div>
      );
    }
    const Renderer = RENDERERS[section.type];
    if (!Renderer) return null;
    return (
      <div key={section.id} data-section-id={section.id}>
        <Renderer section={section} first={index === 0} />
      </div>
    );
  });
}
