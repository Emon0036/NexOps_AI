import {
  BookOpen,
  ChevronDown,
  Heart,
  House,
  LayoutGrid,
  Mail,
  Menu,
  Moon,
  Package,
  Search,
  Sun,
  UserRound,
  X,
} from 'lucide-react';
import { BagIcon } from './BagIcon.jsx';
import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router';
import { formatMoney } from '../../shared/lib/money.js';
import { useFocusTrap } from '../../shared/lib/useFocusTrap.js';
import { useResource } from '../../shared/lib/useResource.js';
import { useAccount } from './account/AccountContext.js';
import { cartCount, useCart } from './cart.js';
import { ProductImage } from './ProductImage.jsx';
import { useStore } from './StoreContext.js';
import { POLICIES, listProducts } from './storeApi.js';
import { StoreLogo } from './StoreLogo.jsx';
import { ThemeLink } from './ThemeLink.jsx';
import { useWishlist } from './wishlist.js';

const LANGUAGE_NAMES = { en: 'English', bn: 'বাংলা' };

const catalogLink = (slug, category) =>
  `/store/${slug}/products${category ? `?category=${encodeURIComponent(category)}` : ''}`;

/** Switches between the store's two languages, keeping the visitor on the same page. */
function LanguageSwitch({ className = '' }) {
  const { store, locale } = useStore();
  const location = useLocation();
  const enabled = store.theme?.locales.enabled ?? [];
  if (enabled.length < 2) return null;
  const other = enabled.find((code) => code !== locale) ?? enabled[0];
  const params = new URLSearchParams(location.search);
  params.set('lang', other);
  return (
    <Link
      to={`${location.pathname}?${params}`}
      lang={other}
      hrefLang={other}
      className={`inline-flex min-h-11 items-center px-2 text-sm font-semibold hover:underline ${className}`}
    >
      {LANGUAGE_NAMES[other]}
    </Link>
  );
}

/** The theme's announcement; without a theme, the free-delivery offer when the store has one. */
function Announcement() {
  const { store, t } = useStore();
  const announcement = store.theme?.header.announcement;
  const text = announcement && t(announcement.text);
  if (text)
    return (
      <div className="s-announce">
        {announcement.link ? <ThemeLink link={announcement.link}>{text}</ThemeLink> : text}
      </div>
    );
  if (store.theme || !store.delivery.freeDeliveryMin) return null;
  return (
    <div className="s-announce">
      Free delivery over <b>{formatMoney(store.delivery.freeDeliveryMin, store.currency)}</b>
    </div>
  );
}

/** Products that match what is being typed, once the typing pauses. */
function Suggestions({ query, onPick }) {
  const { slug } = useStore();
  const { data } = useResource(`suggest:${slug}:${query}`, (signal) =>
    listProducts(slug, { search: query, pageSize: 5 }, signal),
  );
  if (!data?.items.length) return null;
  return (
    <ul className="n-pop n-suggest" aria-label="Matching products">
      {data.items.map((product) => (
        <li key={product.slug}>
          <Link to={`/store/${slug}/products/${product.slug}`} onClick={onPick}>
            <ProductImage image={product.image} className="size-[46px] flex-none" />
            <span className="min-w-0 flex-1">
              <span className="s-clamp-2 text-sm font-bold leading-snug">{product.name}</span>
              <span className="s-muted text-[13px]">{product.category}</span>
            </span>
            <span className="text-sm font-extrabold">
              {formatMoney(product.price, product.currency)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function SearchForm() {
  const { slug, preview } = useStore();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [query, setQuery] = useState(params.get('q') ?? '');
  const [suggest, setSuggest] = useState('');
  const timer = useRef(null);
  const input = useRef(null);

  function close() {
    window.clearTimeout(timer.current);
    setSuggest('');
  }

  useEffect(() => {
    // "/" jumps to search, unless the visitor is typing somewhere or a dialog is open.
    function onKey(event) {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target.closest?.('input, textarea, select, [contenteditable], [role="dialog"]'))
        return;
      event.preventDefault();
      input.current?.focus();
    }
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      window.clearTimeout(timer.current);
    };
  }, []);

  return (
    <form
      role="search"
      className="n-search"
      onKeyDown={(event) => event.key === 'Escape' && close()}
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && close()}
      onSubmit={(event) => {
        event.preventDefault();
        close();
        const q = new FormData(event.currentTarget).get('q').toString().trim();
        navigate(q ? `/store/${slug}/products?q=${encodeURIComponent(q)}` : catalogLink(slug));
      }}
    >
      <label htmlFor="store-search" className="sr-only">
        Search products
      </label>
      <input
        ref={input}
        id="store-search"
        name="q"
        type="search"
        maxLength={80}
        autoComplete="off"
        value={query}
        onChange={(event) => {
          const { value } = event.target;
          setQuery(value);
          window.clearTimeout(timer.current);
          const next = value.trim();
          if (preview || next.length < 2) setSuggest('');
          else timer.current = window.setTimeout(() => setSuggest(next), 250);
        }}
        placeholder="Search products"
      />
      <button type="submit" aria-label="Search">
        <Search size={18} aria-hidden="true" />
      </button>
      <kbd className="n-kbd" aria-hidden="true">
        /
      </kbd>
      {suggest && <Suggestions query={suggest} onPick={close} />}
    </form>
  );
}

/** A theme link; one with sub-links opens a small list (Escape or a click elsewhere closes it). */
function NavItem({ item }) {
  const { t } = useStore();
  const [open, setOpen] = useState(false);
  const label = t(item.label);
  if (!item.children?.length)
    return (
      <ThemeLink link={item.link}>
        <span className="truncate">{label}</span>
      </ThemeLink>
    );
  return (
    <div
      className="relative"
      onKeyDown={(event) => event.key === 'Escape' && setOpen(false)}
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && setOpen(false)}
    >
      <button
        type="button"
        className="n-nav-btn"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="truncate">{label}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <ul className="n-pop absolute left-0 top-full z-40 min-w-56 p-2">
          {[{ id: 'top', link: item.link, label: item.label }, ...item.children].map((child) => (
            <li key={child.id} className="[&>a]:flex [&>a]:max-w-none">
              <ThemeLink link={child.link}>{t(child.label)}</ThemeLink>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The wide "Shop" panel: everything the store sells, its help pages and its hero photo. */
function ShopMenu() {
  const { store, slug, t } = useStore();
  const [open, setOpen] = useState(false);
  const { pathname, search } = useLocation();
  const [shownAt, setShownAt] = useState('');
  const here = `${pathname}${search}`;
  const visible = open && shownAt === here;
  const close = () => setOpen(false);
  const collections = (store.collections ?? []).slice(0, 7);
  const policies = Object.entries(POLICIES).filter(([key]) => store.policies[key]);
  const photo =
    store.theme?.sections.find((s) => s.type === 'hero')?.slides[0]?.image ?? store.hero;
  return (
    <div
      onKeyDown={(event) => event.key === 'Escape' && close()}
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && close()}
    >
      <button
        type="button"
        className="n-nav-btn"
        aria-expanded={visible}
        onClick={() => {
          setShownAt(here);
          setOpen(!visible);
        }}
      >
        Shop <ChevronDown size={14} aria-hidden="true" />
      </button>
      {visible && (
        <div className="n-mega">
          <div className="s-wrap n-mega-grid [&_a]:!no-underline">
            <div>
              <h2>Categories</h2>
              <ul>
                <li>
                  <Link to={catalogLink(slug)}>Shop all</Link>
                </li>
                {store.categories.slice(0, 7).map((category) => (
                  <li key={category}>
                    <Link to={catalogLink(slug, category)}>{category}</Link>
                  </li>
                ))}
              </ul>
            </div>
            {collections.length > 0 && (
              <div>
                <h2>Collections</h2>
                <ul>
                  {collections.map((collection) => (
                    <li key={collection.slug}>
                      <Link to={`/store/${slug}/products?collection=${collection.slug}`}>
                        {collection.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div>
              <h2>Help</h2>
              <ul>
                <li>
                  <Link to={`/store/${slug}/orders/track`}>Track an order</Link>
                </li>
                {policies.map(([key, label]) => (
                  <li key={key}>
                    <Link to={`/store/${slug}/pages/${key}`}>{label}</Link>
                  </li>
                ))}
                <li>
                  <Link to={`/store/${slug}/contact`}>Contact</Link>
                </li>
              </ul>
            </div>
            {photo && (
              <Link to={catalogLink(slug)} className="n-mega-feat !p-0">
                <img src={photo.url} alt="" width={photo.width} height={photo.height} />
                <span>{t(store.theme?.brand.tagline) || store.tagline || 'See everything'}</span>
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ModeButton() {
  const { mode } = useStore();
  const Icon = mode.dark ? Sun : Moon;
  return (
    <button
      type="button"
      className="s-icon-btn"
      onClick={mode.toggle}
      aria-pressed={mode.dark}
      aria-label="Dark mode"
      title={mode.dark ? 'Switch to light' : 'Switch to dark'}
    >
      <Icon size={20} aria-hidden="true" />
    </button>
  );
}

function MenuDrawer({ onClose }) {
  const { store, slug, t } = useStore();
  const account = useAccount();
  const themeLinks = store.theme?.header.links ?? [];
  const ref = useFocusTrap(true, onClose);
  const policies = Object.entries(POLICIES).filter(([key]) => store.policies[key]);
  return (
    <>
      <div className="s-scrim" onClick={onClose} aria-hidden="true" />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        data-side="left"
        className="s-drawer"
        tabIndex={-1}
        // Any link chosen here leaves the menu behind.
        onClick={(event) => event.target.closest('a') && onClose()}
      >
        <div className="n-drawer-head">
          <span className="s-head n-h3">{store.name}</span>
          <button type="button" className="s-icon-btn" onClick={onClose} aria-label="Close menu">
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-3 py-4">
          {themeLinks.length > 0 && (
            <nav aria-label="Main" className="n-menu mb-4">
              {themeLinks.map((item) => (
                <div key={item.id}>
                  <ThemeLink link={item.link}>{t(item.label)}</ThemeLink>
                  {item.children?.map((child) => (
                    <div key={child.id} className="pl-4">
                      <ThemeLink link={child.link}>{t(child.label)}</ThemeLink>
                    </div>
                  ))}
                </div>
              ))}
            </nav>
          )}
          <h2 className="n-f-title px-3 pb-2">Shop</h2>
          <nav aria-label="Shop" className="n-menu">
            <Link to={catalogLink(slug)}>Shop all</Link>
            {store.categories.map((category) => (
              <Link key={category} to={catalogLink(slug, category)}>
                {category}
              </Link>
            ))}
          </nav>
          <h2 className="n-f-title px-3 pb-2 pt-5">Help and account</h2>
          <nav aria-label="Store information" className="n-menu">
            {account.status !== 'off' && (
              <Link to={`/store/${slug}/account`}>
                <UserRound size={19} aria-hidden="true" />
                {account.status === 'signedIn' ? 'Your account' : 'Sign in or create an account'}
              </Link>
            )}
            <Link to={`/store/${slug}/wishlist`}>
              <Heart size={19} aria-hidden="true" />
              Wishlist
            </Link>
            <Link to={`/store/${slug}/orders/track`}>
              <Package size={19} aria-hidden="true" />
              Track an order
            </Link>
            <Link to={`/store/${slug}/contact`}>
              <Mail size={19} aria-hidden="true" />
              Contact
            </Link>
            {policies.map(([key, label]) => (
              <Link key={key} to={`/store/${slug}/pages/${key}`}>
                <BookOpen size={19} aria-hidden="true" />
                {label}
              </Link>
            ))}
          </nav>
          <LanguageSwitch className="mt-3 px-3" />
        </div>
      </div>
    </>
  );
}

/** Account entry in the header: sign in, or the signed-in shopper's account. */
function AccountLink() {
  const { slug } = useStore();
  const account = useAccount();
  if (account.status === 'off') return null;
  const signedIn = account.status === 'signedIn';
  const label = signedIn ? `Your account, ${account.account.name}` : 'Sign in';
  return (
    <Link
      to={signedIn ? `/store/${slug}/account` : `/store/${slug}/account/sign-in`}
      className="s-icon-btn n-wide"
      aria-label={label}
      title={label}
      data-testid="store-account-link"
    >
      <UserRound size={21} aria-hidden="true" />
      {signedIn && (
        <span
          aria-hidden="true"
          className="absolute right-1.5 top-1.5 size-2.5 rounded-full bg-(--s-accent) ring-2 ring-(--s-paper)"
        />
      )}
    </Link>
  );
}

const Count = ({ value }) =>
  value > 0 ? (
    <span aria-hidden="true" className="n-count">
      {value}
    </span>
  ) : null;

export function StoreHeader() {
  const { store, slug, openCart } = useStore();
  const count = cartCount(useCart(slug));
  const wishCount = useWishlist(slug).length;
  const [menuOpen, setMenuOpen] = useState(false);
  const { search } = useLocation();
  const category = new URLSearchParams(search).get('category');
  const themeLinks = store.theme?.header.links ?? [];

  return (
    <>
      <Announcement />
      <header className="n-header">
        <div className="s-wrap n-head-row">
          <button
            type="button"
            className="s-icon-btn n-burger"
            onClick={() => setMenuOpen(true)}
            aria-label="Open menu"
            aria-expanded={menuOpen}
          >
            <Menu size={22} aria-hidden="true" />
          </button>
          <Link to={`/store/${slug}`} className="n-logo" aria-label={`${store.name} home`}>
            <StoreLogo />
          </Link>
          <SearchForm />
          <div className="n-head-icons">
            <LanguageSwitch className="max-[760px]:hidden" />
            <ModeButton />
            <Link
              to={`/store/${slug}/wishlist`}
              className="s-icon-btn n-wide"
              aria-label={`Wishlist, ${wishCount} ${wishCount === 1 ? 'item' : 'items'}`}
            >
              <Heart size={21} aria-hidden="true" />
              <Count value={wishCount} />
            </Link>
            <AccountLink />
            <button
              type="button"
              className="s-icon-btn"
              onClick={openCart}
              aria-label={`Cart, ${count} ${count === 1 ? 'item' : 'items'}`}
            >
              <BagIcon size={21} aria-hidden="true" />
              <Count value={count} />
            </button>
          </div>
          <nav aria-label="Shop" className="n-nav">
            {themeLinks.length > 0 ? (
              themeLinks.slice(0, 6).map((item) => <NavItem key={item.id} item={item} />)
            ) : (
              <>
                <ShopMenu />
                {store.categories.slice(0, 4).map((name) => (
                  <Link
                    key={name}
                    to={catalogLink(slug, name)}
                    aria-current={name === category ? 'page' : undefined}
                  >
                    <span className="truncate">{name}</span>
                  </Link>
                ))}
                {store.content?.journal && <NavLink to={`/store/${slug}/journal`}>Journal</NavLink>}
              </>
            )}
          </nav>
        </div>
      </header>
      {/* Outside the header: its blur would trap a fixed drawer inside it. */}
      {menuOpen && <MenuDrawer onClose={() => setMenuOpen(false)} />}
    </>
  );
}

/** Phone navigation along the bottom edge. */
export function BottomNav() {
  const { slug, openCart } = useStore();
  const account = useAccount();
  const count = cartCount(useCart(slug));
  const wishCount = useWishlist(slug).length;
  const base = `/store/${slug}`;
  return (
    <nav className="n-bottom-nav" aria-label="Quick links">
      <NavLink to={base} end>
        <House size={22} aria-hidden="true" />
        Home
      </NavLink>
      <NavLink to={`${base}/products`}>
        <LayoutGrid size={22} aria-hidden="true" />
        Shop
      </NavLink>
      <NavLink to={`${base}/wishlist`}>
        <Heart size={22} aria-hidden="true" />
        Wishlist
        <Count value={wishCount} />
      </NavLink>
      <button type="button" onClick={openCart} aria-label="Open cart">
        <BagIcon size={22} aria-hidden="true" />
        Cart
        <Count value={count} />
      </button>
      {account.status !== 'off' && (
        <NavLink to={`${base}/account`}>
          <UserRound size={22} aria-hidden="true" />
          Account
        </NavLink>
      )}
    </nav>
  );
}
