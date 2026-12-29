import { useEffect, useState } from 'react';
import { useResource } from '../../shared/lib/useResource.js';
import { listCollections, listFamilies, listPageLinks } from './storefrontApi.js';

export const checkboxClass = 'size-4 shrink-0 accent-[var(--c-primary)]';

/** Collections, variant groups and Page links of the store, loaded once per panel. */
export function useStoreCatalog(businessId) {
  const collections = useResource(`store-collections:${businessId}`, (s) =>
    listCollections(businessId, s),
  );
  const families = useResource(`store-families:${businessId}`, (s) => listFamilies(businessId, s));
  const pages = useResource(`store-pages:${businessId}`, (s) => listPageLinks(businessId, s));
  return {
    collections: collections.data?.collections ?? [],
    families: families.data?.families ?? [],
    // Only active links can promote; revoked or expired ones are listed on the Pages tab.
    links: (pages.data?.links ?? []).filter((l) => l.status === 'active'),
    reload() {
      collections.reload();
      families.reload();
      pages.reload();
    },
  };
}

export const BLOCK_REASONS = {
  not_found: 'no longer available',
  not_active: 'archived product',
  archived: 'archived by its business',
  revoked: 'removed from the store',
  rights_lost: 'owner rights changed',
};

/** Debounced value for search boxes. */
export function useDebounced(value, ms) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}
