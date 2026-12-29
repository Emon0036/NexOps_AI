import { useResource } from '../../shared/lib/useResource.js';
import { useStore, useStoreMeta } from './StoreContext.js';
import { listProducts } from './storeApi.js';
import { ThemeSections } from './ThemeSections.jsx';

/** Home arranged from the published theme (Commerce 2.2 E01B). */
export function ThemedHome() {
  const { store, t } = useStore();
  const sections = store.theme.sections;
  useStoreMeta(
    store.name,
    t(store.theme.brand.tagline) || store.tagline || store.heroBody || `Shop ${store.name}`,
  );
  return (
    <>
      {sections[0]?.type !== 'hero' && <h1 className="sr-only">{store.name}</h1>}
      <ThemeSections sections={sections} />
    </>
  );
}

export function StoreHome() {
  const { store } = useStore();
  return store.theme ? <ThemedHome /> : <DefaultHome />;
}

/** A store that has not published a theme: the NOVARA order, filled from its settings. */
function DefaultHome() {
  const { store, slug } = useStore();
  useStoreMeta(store.name, store.tagline || store.heroBody || `Shop ${store.name}`);
  const newest = useResource(`home:${slug}`, (signal) =>
    listProducts(slug, { pageSize: 8 }, signal),
  );
  return (
    <ThemeSections
      sections={[
        {
          id: 'home-hero',
          type: 'hero',
          slides: [{ id: 'first', title: {}, body: {}, cta: null, image: null }],
        },
        ...(store.categories.length > 1
          ? [
              {
                id: 'home-categories',
                type: 'categoryTiles',
                title: { en: 'Shop by category' },
                tiles: [],
              },
            ]
          : []),
        {
          id: 'home-new',
          type: 'productCollection',
          title: { en: 'New in' },
          viewAll: { to: '/products' },
          status: newest.status,
          items: newest.data?.items,
          onRetry: newest.reload,
          emptyText: 'New products are on their way. Check back soon.',
        },
        { id: 'home-delivery', type: 'delivery', title: { en: 'Delivery' } },
      ]}
    />
  );
}
