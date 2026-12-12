import { Plus, Users } from 'lucide-react';
import { useState } from 'react';
import { useBusiness } from '../../app/businessContext.js';
import { createCustomer, listCustomers } from '../operations/operationsApi.js';
import { useResource } from '../../shared/lib/useResource.js';
import { Badge } from '../../shared/ui/Badge.jsx';
import { Button } from '../../shared/ui/Button.jsx';
import { Card, PageHeader } from '../../shared/ui/Card.jsx';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states.jsx';
import { td, th, tr } from '../../shared/ui/table.js';

export default function CustomersPage() {
  const { business, role } = useBusiness();
  const resource = useResource(`customers:${business.id}`, (s) => listCustomers(business.id, s));
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', city: '', area: '' });
  const canWrite = ['owner', 'manager'].includes(role);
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
      setAdding(false);
      setForm({ name: '', phone: '', city: '', area: '' });
      resource.reload();
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <PageHeader
        title="Customers"
        desc="People who have ordered from this business."
        actions={
          canWrite ? (
            <Button
              size="sm"
              variant="primary"
              icon={<Plus />}
              onClick={() => setAdding((v) => !v)}
            >
              Add customer
            </Button>
          ) : null
        }
      />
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
            title="No customers yet"
            body="Add a customer or create an order for one."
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
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
