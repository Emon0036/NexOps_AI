import { useResource } from '../../shared/lib/useResource.js';
import { getFacets } from './storeApi.js';

/**
 * Categories with counts and photos, brands and the highest price. The store's own category list
 * is the fallback, so navigation works while this loads or if it fails.
 */
export function useFacets(store, slug) {
  const { data } = useResource(`facets:${slug}`, (signal) => getFacets(slug, signal));
  const known = new Map((data?.categories ?? []).map((c) => [c.name, c]));
  return {
    categories: store.categories.map((name) => known.get(name) ?? { name }),
    brands: data?.brands ?? [],
    maxPrice: Math.ceil(Number(data?.maxPrice ?? 0)),
  };
}
