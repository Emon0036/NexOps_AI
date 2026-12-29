import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from './Button.jsx';

/** Prev/next pagination footer for tables. `page` is 1-based. */
export function Pagination({ page, pageSize, total, onPage, noun = 'results' }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav
      aria-label="Pagination"
      className="flex items-center justify-between gap-3 border-t border-line px-5 py-3 text-xs text-muted"
    >
      <span className="tabular">
        {from}–{to} of {total} {noun}
      </span>
      <span className="flex items-center gap-1">
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Previous page"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          <ChevronLeft aria-hidden="true" />
        </Button>
        <span className="tabular px-1">
          Page {page} of {pages}
        </span>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Next page"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
        >
          <ChevronRight aria-hidden="true" />
        </Button>
      </span>
    </nav>
  );
}
