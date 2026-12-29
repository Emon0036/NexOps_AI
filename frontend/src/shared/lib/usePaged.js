import { useState } from 'react';

/**
 * Client-side paging for preview lists. Resets to page 1 whenever `resetKey` changes
 * (e.g. a search or filter), using the "adjust state during render" pattern.
 */
export function usePaged(items, pageSize, resetKey) {
  const [page, setPage] = useState(1);
  const [lastKey, setLastKey] = useState(resetKey);
  if (lastKey !== resetKey) {
    setLastKey(resetKey);
    setPage(1);
  }
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const current = Math.min(page, pages);
  return {
    page: current,
    setPage,
    pageItems: items.slice((current - 1) * pageSize, current * pageSize),
  };
}
