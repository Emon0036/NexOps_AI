import { Package } from 'lucide-react';
import { useState } from 'react';
import { useBusiness } from '../../app/businessContext.js';
import { createProduct, listProducts, updateProduct } from '../operations/operationsApi.js';
import { useResource } from '../../shared/lib/useResource.js';
import { formatBDT } from '../../shared/lib/format.js';
import { Badge } from '../../shared/ui/Badge.jsx';
import { Button } from '../../shared/ui/Button.jsx';
import { Card } from '../../shared/ui/Card.jsx';
import { Pagination } from '../../shared/ui/Pagination.jsx';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states.jsx';
import { td, th, tr } from '../../shared/ui/table.js';

/** The catalog. `adding` opens the form above the list. */
export function ProductList({ adding, onAdded }) {
  const { business, role } = useBusiness();
  const [page, setPage] = useState(1);
  const resource = useResource(`products:${business.id}:${page}`, (signal) =>
    listProducts(business.id, signal, page),
  );
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: '', sku: '', category: '', price: '', stockQty: '0' });
  const canWrite = ['owner', 'manager'].includes(role);
  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await createProduct(business.id, {
        ...form,
        price: form.price,
        stockQty: Number(form.stockQty || 0),
        category: form.category || null,
      });
      onAdded();
      setForm({ name: '', sku: '', category: '', price: '', stockQty: '0' });
      resource.reload();
    } finally {
      setSaving(false);
    }
  };
  const archive = async (product) => {
    await updateProduct(business.id, product.id, { status: 'archived' });
    resource.reload();
  };
  return (
    <>
      {adding && (
        <Card className="mb-4 p-5">
          <form onSubmit={submit} className="grid gap-3 md:grid-cols-5">
            <input
              aria-label="Product name"
              required
              maxLength={160}
              className="rounded-ui border border-line px-3 py-2"
              placeholder="Product name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <input
              aria-label="SKU"
              required
              maxLength={80}
              className="rounded-ui border border-line px-3 py-2"
              placeholder="SKU"
              value={form.sku}
              onChange={(e) => setForm({ ...form, sku: e.target.value })}
            />
            <input
              aria-label="Category"
              maxLength={80}
              className="rounded-ui border border-line px-3 py-2"
              placeholder="Category"
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
            />
            <input
              aria-label="Price"
              required
              inputMode="decimal"
              className="rounded-ui border border-line px-3 py-2"
              placeholder="Price"
              value={form.price}
              onChange={(e) => setForm({ ...form, price: e.target.value })}
            />
            <div className="flex gap-2">
              <input
                aria-label="Initial stock"
                type="number"
                min="0"
                className="min-w-0 flex-1 rounded-ui border border-line px-3 py-2"
                value={form.stockQty}
                onChange={(e) => setForm({ ...form, stockQty: e.target.value })}
              />
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving' : 'Save'}
              </Button>
            </div>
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
            body="Products couldn't be loaded."
            action={<Button onClick={resource.reload}>Try again</Button>}
          />
        </Card>
      )}
      {resource.status === 'ready' && resource.data.items.length === 0 && (
        <Card>
          <EmptyState
            icon={<Package />}
            title="No products yet"
            body="Add your first product to start tracking catalog and stock."
          />
        </Card>
      )}
      {resource.status === 'ready' && resource.data.items.length > 0 && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={th}>Product</th>
                  <th className={th}>SKU</th>
                  <th className={th}>Category</th>
                  <th className={th}>Stock</th>
                  <th className={th}>Price</th>
                  <th className={th}>Status</th>
                  {canWrite && (
                    <th className={th}>
                      <span className="sr-only">Actions</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {resource.data.items.map((p) => (
                  <tr key={p.id} className={tr}>
                    <td className={td}>
                      <span className="font-medium">{p.name}</span>
                    </td>
                    <td className={td}>{p.sku}</td>
                    <td className={td}>{p.category || '—'}</td>
                    <td className={td}>{p.stockQty}</td>
                    <td className={td}>{formatBDT(p.price)}</td>
                    <td className={td}>
                      <Badge>{p.status}</Badge>
                    </td>
                    {canWrite && (
                      <td className={td}>
                        {p.status !== 'archived' && (
                          <Button size="xs" onClick={() => archive(p)}>
                            Archive
                          </Button>
                        )}
                      </td>
                    )}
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
              noun="products"
            />
          )}
        </Card>
      )}
    </>
  );
}
