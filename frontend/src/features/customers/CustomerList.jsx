import { Users } from 'lucide-react';
import { useState } from 'react';
import { useBusiness } from '../../app/businessContext.js';
import { createCustomer, listCustomers } from '../operations/operationsApi.js';
import { useResource } from '../../shared/lib/useResource.js';
import { Badge } from '../../shared/ui/Badge.jsx';
import { Button } from '../../shared/ui/Button.jsx';
import { Card } from '../../shared/ui/Card.jsx';
import { Pagination } from '../../shared/ui/Pagination.jsx';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states.jsx';
import { td, th, tr } from '../../shared/ui/table.js';
import { SearchInput } from '../../shared/ui/form.jsx';
import { CustomerDetail } from './CustomerDetail.jsx';

/** Everyone who ordered or was added by staff. `adding` opens the form above the list. */
export function CustomerList({ adding, onAdded }) {
  const { business, role } = useBusiness();
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(null);
  const [page, setPage] = useState(1);
  const resource = useResource(`customers:${business.id}:${query}:${page}`, (s) =>
    listCustomers(business.id, s, query, page),
  );
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', city: '', area: '' });
  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await createCustomer(business.id, {
        ...form,
        phone: form.phone || null,
        city: form.city || null,
        area: form.area || null,
      });
      onAdded();
      setForm({ name: '', phone: '', city: '', area: '' });
      resource.reload();
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      {adding && (
        <Card className="mb-4 p-5">
          <form onSubmit={submit} className="grid gap-3 md:grid-cols-5">
            <input
              aria-label="Customer name"
              required
              className="rounded-ui border border-line px-3 py-2"
              placeholder="Name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <input
              aria-label="Phone"
              className="rounded-ui border border-line px-3 py-2"
              placeholder="Phone"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
            <input
              aria-label="City"
              className="rounded-ui border border-line px-3 py-2"
              placeholder="City"
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
            />
            <input
              aria-label="Area"
              className="rounded-ui border border-line px-3 py-2"
              placeholder="Area"
              value={form.area}
              onChange={(e) => setForm({ ...form, area: e.target.value })}
            />
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving' : 'Save'}
            </Button>
          </form>
        </Card>
      )}
      <form
        role="search"
        className="mb-4 max-w-md"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(search.trim());
          setPage(1);
        }}
      >
        <SearchInput
          value={search}
          onChange={(value) => {
            setSearch(value);
            if (!value) {
              setQuery('');
              setPage(1);
            }
          }}
          label="Search customers"
          placeholder="Name, phone, city or area"
        />
      </form>
      {resource.status === 'loading' && (
        <Card>
          <Skeleton className="m-5 h-48" />
        </Card>
      )}
      {resource.status === 'error' && (
        <Card>
          <ErrorState
            body="Customers couldn't be loaded."
            action={<Button onClick={resource.reload}>Try again</Button>}
          />
        </Card>
      )}
      {resource.status === 'ready' && resource.data.items.length === 0 && (
        <Card>
          <EmptyState
            icon={<Users />}
            title={query ? 'No customers match this search' : 'No customers yet'}
            body={
              query
                ? 'Check the spelling or search by phone number.'
                : 'Customers appear here when they order from your store, or add one yourself.'
            }
          />
        </Card>
      )}
      {resource.status === 'ready' && resource.data.items.length > 0 && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={th}>Customer</th>
                  <th className={th}>Phone</th>
                  <th className={th}>Location</th>
                  <th className={th}>Segment</th>
                  <th className={th}>
                    <span className="sr-only">Details</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {resource.data.items.map((c) => (
                  <tr key={c.id} className={tr}>
                    <td className={td}>
                      <span className="font-medium">{c.name}</span>
                    </td>
                    <td className={td}>{c.phone || '—'}</td>
                    <td className={td}>{[c.area, c.city].filter(Boolean).join(', ') || '—'}</td>
                    <td className={td}>
                      <Badge>{c.status}</Badge>
                    </td>
                    <td className={td}>
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() => setOpen(c)}
                        aria-label={`View ${c.name}`}
                      >
                        View
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {resource.data.total > resource.data.pageSize && (
            <Pagination
              page={page}
              pageSize={resource.data.pageSize}
              total={resource.data.total}
              onPage={setPage}
              noun="customers"
            />
          )}
        </Card>
      )}
      {open && (
        <CustomerDetail
          businessId={business.id}
          customer={open}
          canErase={role === 'owner'}
          onClose={() => setOpen(null)}
          onErased={() => {
            setOpen(null);
            resource.reload();
          }}
        />
      )}
    </>
  );
}
