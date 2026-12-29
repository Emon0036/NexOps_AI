import { Link } from 'react-router';
import { NewsletterForm } from './NewsletterForm.jsx';
import { useStore } from './StoreContext.js';
import { POLICIES } from './storeApi.js';
import { storeFacts, takesCash } from './storeFacts.js';
import { StoreLogo } from './StoreLogo.jsx';
import { ThemeLink } from './ThemeLink.jsx';

export function StoreFooter() {
  const { store, slug, t } = useStore();
  const tagline = t(store.theme?.brand.tagline) || store.tagline;
  const themeLinks = store.theme?.footer.links ?? [];
  const note = t(store.theme?.footer.note);
  const policies = Object.entries(POLICIES).filter(([key]) => store.policies[key]);
  const { email, phone } = store.contact;
  const base = `/store/${slug}`;
  return (
    <footer className="n-footer">
      <div className="s-wrap n-foot-grid">
        <div>
          <Link to={base} className="n-logo" aria-label={`${store.name} home page`}>
            <StoreLogo />
          </Link>
          {tagline && <p className="mt-4 max-w-[330px] text-[15px] text-[#cbbfa9]">{tagline}</p>}
          {note && <p className="mt-3 max-w-[330px] whitespace-pre-line text-sm">{note}</p>}
          <div className="n-foot-links mt-3">
            {phone && <a href={`tel:${phone.replace(/[^\d+]/g, '')}`}>{phone}</a>}
            {email && <a href={`mailto:${email}`}>{email}</a>}
          </div>
        </div>
        <nav aria-label="Shop links" className="n-foot-links">
          <p className="n-foot-title">Shop</p>
          <Link to={`${base}/products`}>All products</Link>
          {store.categories.slice(0, 5).map((category) => (
            <Link key={category} to={`${base}/products?category=${encodeURIComponent(category)}`}>
              {category}
            </Link>
          ))}
        </nav>
        <nav aria-label="Store information" className="n-foot-links">
          <p className="n-foot-title">Help</p>
          {policies.map(([key, label]) => (
            <Link key={key} to={`${base}/pages/${key}`}>
              {label}
            </Link>
          ))}
          <Link to={`${base}/orders/track`}>Track an order</Link>
          <Link to={`${base}/contact`}>Contact</Link>
          {/* Only sections with something published get a link. */}
          {[
            ['about', 'About'],
            ['faq', 'Questions and answers'],
            ['journal', 'Journal'],
          ].map(
            ([key, label]) =>
              store.content?.[key] && (
                <Link key={key} to={`${base}/${key}`}>
                  {label}
                </Link>
              ),
          )}
        </nav>
        <div className="n-foot-wide">
          <p className="n-foot-title">Letters from {store.name}</p>
          <p className="text-[15px] text-[#cbbfa9]">News and new arrivals, only if you confirm.</p>
          <NewsletterForm compact />
          {themeLinks.length > 0 && (
            <nav aria-label="Footer" className="n-foot-links mt-4 flex flex-wrap gap-x-5">
              {themeLinks.map((link) => (
                <ThemeLink key={link.id} link={link.link}>
                  {t(link.label)}
                </ThemeLink>
              ))}
            </nav>
          )}
        </div>
      </div>
      <div className="n-foot-line">
        <ul className="s-wrap n-foot-trust">
          {storeFacts(store)
            .slice(-3)
            .map(({ id, icon: Icon, title, body }) => (
              <li key={id}>
                <Icon size={22} aria-hidden="true" />
                <div className="min-w-0 break-words">
                  {title}
                  <span>{body}</span>
                </div>
              </li>
            ))}
        </ul>
      </div>
      <div className="n-foot-line">
        <div className="s-wrap n-foot-bottom">
          <span>
            © {new Date().getFullYear()} {store.name}. Store powered by NexOps.
          </span>
          {takesCash(store) && <span className="n-foot-pay">Cash on delivery</span>}
        </div>
      </div>
    </footer>
  );
}
