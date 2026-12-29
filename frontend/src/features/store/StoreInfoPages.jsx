import { useParams } from 'react-router';
import { ContactForm } from './ContactForm.jsx';
import { Crumbs } from './Crumbs.jsx';
import { useStore, useStoreMeta } from './StoreContext.js';
import { BackToShop, StoreMessage } from './StoreStates.jsx';
import { POLICIES } from './storeApi.js';

export function StorePolicy() {
  const { store, slug, t } = useStore();
  const { policy } = useParams();
  const title = POLICIES[policy];
  useStoreMeta(`${title ?? 'Page not found'} | ${store.name}`);
  if (!title) return <StoreMessage title="Page not found" action={<BackToShop slug={slug} />} />;
  // A theme may override the policy text, per language (Commerce 2.2 E01B).
  const text = t(store.theme?.content.policies[policy]) || store.policies[policy];
  return (
    <article className="s-wrap !max-w-[860px] pb-10">
      <Crumbs items={[{ label: 'Home', to: `/store/${slug}` }, { label: title }]} />
      <h1 className="s-head n-h1-page">{title}</h1>
      {text ? (
        <p className="n-panel mt-6 whitespace-pre-line break-words leading-relaxed">{text}</p>
      ) : (
        <p className="s-muted mt-6">
          {store.name} hasn&apos;t published this policy yet. Contact the store with any questions.
        </p>
      )}
    </article>
  );
}

export function StoreContact() {
  const { store, slug } = useStore();
  useStoreMeta(`Contact | ${store.name}`);
  const { email, phone, address } = store.contact;
  const rows = [
    phone && {
      label: 'Phone',
      node: (
        <a className="s-link" href={`tel:${phone.replace(/[^\d+]/g, '')}`}>
          {phone}
        </a>
      ),
    },
    email && {
      label: 'Email',
      node: (
        <a className="s-link break-all" href={`mailto:${email}`}>
          {email}
        </a>
      ),
    },
    address && { label: 'Address', node: <span className="whitespace-pre-line">{address}</span> },
  ].filter(Boolean);
  return (
    <div className="s-wrap !max-w-[860px] pb-10">
      <Crumbs items={[{ label: 'Home', to: `/store/${slug}` }, { label: 'Contact' }]} />
      <h1 className="s-head n-h1-page">Contact {store.name}</h1>
      {rows.length ? (
        <dl className="n-panel mt-6 grid gap-x-6 gap-y-4 sm:grid-cols-[140px_1fr]">
          {rows.map((row) => (
            <div key={row.label} className="contents">
              <dt className="n-eyebrow pt-1">{row.label}</dt>
              <dd className="break-words">{row.node}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="s-muted mt-6">This store hasn&apos;t added contact details yet.</p>
      )}
      <ContactForm />
    </div>
  );
}
