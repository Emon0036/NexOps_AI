import { useState } from 'react';
import { Button } from '../../shared/ui/Button.jsx';
import { Card } from '../../shared/ui/Card.jsx';
import { SearchInput } from '../../shared/ui/form.jsx';
import { Pagination } from '../../shared/ui/Pagination.jsx';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states.jsx';
import { td, th, tr } from '../../shared/ui/table.js';

/**
 * One paged list with its loading, error and empty states.
 * @param {{
 *   resource: ReturnType<typeof import('../../shared/lib/useResource.js').useResource>,
 *   columns: { header: string, cell: (row: any) => import('react').ReactNode, hidden?: boolean }[],
 *   rowKey: (row: any) => string,
 *   empty: { icon: import('react').ReactNode, title: string, body: string },
 *   noun: string,
 *   onPage: (page: number) => void,
 * }} props  `hidden` keeps a column's heading for screen readers only.
 */
export function RecordTable({ resource, columns, rowKey, empty, noun, onPage }) {
  if (resource.status === 'loading')
    return (
      <Card>
        <Skeleton className="m-5 h-48" />
      </Card>
    );
  if (resource.status === 'error')
    return (
      <Card>
        <ErrorState
          body="This list couldn't be loaded."
          action={<Button onClick={resource.reload}>Try again</Button>}
        />
      </Card>
    );
  const { items, total, page, pageSize } = resource.data;
  if (items.length === 0)
    return (
      <Card>
        <EmptyState {...empty} />
      </Card>
    );
  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.header} className={th}>
                  {c.hidden ? <span className="sr-only">{c.header}</span> : c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((row) => (
              <tr key={rowKey(row)} className={tr}>
                {columns.map((c) => (
                  <td key={c.header} className={td}>
                    {c.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination page={page} pageSize={pageSize} total={total} onPage={onPage} noun={noun} />
    </Card>
  );
}

/** A search box that asks the server when submitted, and again when cleared. */
export function RecordSearch({ label, placeholder, onSearch }) {
  const [text, setText] = useState('');
  return (
    <form
      role="search"
      className="w-full max-w-md"
      onSubmit={(e) => {
        e.preventDefault();
        onSearch(text.trim());
      }}
    >
      <SearchInput
        value={text}
        onChange={(value) => {
          setText(value);
          if (!value) onSearch('');
        }}
        label={label}
        placeholder={placeholder}
      />
    </form>
  );
}
