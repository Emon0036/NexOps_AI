import { useSearchParams, Link } from 'react-router';
import { Boxes, PackageCheck, Warehouse } from 'lucide-react';
import { useState } from 'react';
import { useBusiness } from '../../app/businessContext.js';
import { adjustStock, listMovements, listInventory } from '../operations/operationsApi.js';
import { useResource } from '../../shared/lib/useResource.js';
import { formatNumber } from '../../shared/lib/format.js';
import { Button } from '../../shared/ui/Button.jsx';
import { Card, PageHeader } from '../../shared/ui/Card.jsx';
import { Stat } from '../../shared/ui/display.jsx';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states.jsx';
import { StockBadge } from '../../shared/ui/statusBadges.jsx';
import { td, th, tr } from '../../shared/ui/table.js';
import { InventoryAlerts } from './InventoryAlerts.jsx';

function MovementHistory({ id, from, to }) {
  const [page, setPage] = useState(1);
  const resource = useResource(['movements', id, from, to, page].join(':'), (s) =>
    listMovements(id, s, { from, to, page }),
  );
  return (
    <Card className="mb-4 space-y-3 p-4 text-sm">
      <h2 className="font-head text-[17px] leading-snug font-semibold">Stock movements</h2>
      <p>
        {from} – {to} · Asia/Dhaka ·{' '}
        <Link className="text-primary" to="?">
          Clear filter
        </Link>
      </p>
      {resource.status === 'loading' && <Skeleton className="h-24" />}
      {resource.status === 'error' && <Button onClick={resource.reload}>Retry movements</Button>}
      {resource.data?.total === 0 && <p>No movements in this period.</p>}
      {resource.data?.items.map((row) => (
        <div key={row.id} className="flex justify-between gap-3 border-t border-line pt-2">
          <span className="wrap-anywhere">
            {row.name} · {row.sku}
            <br />
            <span className="text-xs text-muted">
              {new Date(row.createdAt).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' })}
            </span>
          </span>
          <strong>
            {row.delta > 0 ? '+' : ''}
            {row.delta}
          </strong>
        </div>
      ))}
      {resource.data?.total > resource.data?.pageSize && (
        <div className="flex gap-2">
          <Button disabled={page === 1} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <Button
            disabled={page * resource.data.pageSize >= resource.data.total}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </div>
      )}
    </Card>
  );
}
export default function InventoryPage() {
  const { business, role } = useBusiness();
  const [params] = useSearchParams();
  const { from, to } = Object.fromEntries(params);
  const alerts = params.get('status') === 'alerts';
  const resource = useResource('inventory:' + business.id + ':' + alerts, (s) =>
    listInventory(business.id, s, alerts),
  );
  const [adjusting, setAdjusting] = useState(null);
  const [alertsVersion, setAlertsVersion] = useState(0);
  const [delta, setDelta] = useState('');
  const [reason, setReason] = useState('');
  const canAdjust = ['owner', 'manager'].includes(role);
  const submit = async (e) => {
    e.preventDefault();
    await adjustStock(business.id, {
      productId: adjusting.product.id,
      deltaQty: Number(delta),
      reason,
    });
    setAdjusting(null);
    setDelta('');
    setReason('');
    resource.reload();
    setAlertsVersion((n) => n + 1);
  };
  const items = resource.status === 'ready' ? resource.data.items : [];
  const units = items.reduce((sum, item) => sum + item.stockQty, 0);
  return (
    <>
      <PageHeader title="Inventory" desc="Stock levels and audited adjustments." />
      {from && to && (
        <MovementHistory
          key={[business.id, from, to, alertsVersion].join(':')}
          id={business.id}
          from={from}
          to={to}
        />
      )}
      {alerts && (
        <p className="mb-3 text-sm">
          Low and out of stock ·{' '}
          <Link className="text-primary" to="?">
            Clear filter
          </Link>
        </p>
      )}
      <InventoryAlerts businessId={business.id} version={alertsVersion} className="mb-4" />
      {resource.status === 'loading' && (
        <Card>
          <Skeleton className="m-5 h-48" />
        </Card>
      )}
      {resource.status === 'error' && (
        <Card>
          <ErrorState
            body="Inventory couldn't be loaded."
            action={<Button onClick={resource.reload}>Try again</Button>}
          />
        </Card>
      )}
      {resource.status === 'ready' && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
            <Stat label="Units in stock" value={formatNumber(units)} icon={<Boxes />} />
            <Stat label="Products" value={formatNumber(items.length)} icon={<Warehouse />} />
            <Stat
              label="Low stock"
              value={formatNumber(
                items.filter((i) => i.stockQty > 0 && i.stockQty <= i.lowStockAt).length,
              )}
              icon={<PackageCheck />}
            />
          </div>
          {adjusting && (
            <Card className="mb-4 p-5">
              <form onSubmit={submit} className="flex flex-col gap-3 sm:flex-row">
                <span className="self-center text-sm font-medium">{adjusting.product.name}</span>
                <input
                  aria-label="Stock change"
                  required
                  type="number"
                  className="rounded-ui border border-line px-3 py-2"
                  placeholder="+/- quantity"
                  value={delta}
                  onChange={(e) => setDelta(e.target.value)}
                />
                <input
                  aria-label="Adjustment reason"
                  required
                  maxLength={160}
                  className="min-w-0 flex-1 rounded-ui border border-line px-3 py-2"
                  placeholder="Reason"
                  list="adjustment-reasons"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
                <datalist id="adjustment-reasons">
                  <option value="Damaged or faulty" />
                  <option value="New stock received" />
                  <option value="Counted again" />
                </datalist>
                <Button type="submit">Apply</Button>
                <Button type="button" variant="secondary" onClick={() => setAdjusting(null)}>
                  Cancel
                </Button>
              </form>
            </Card>
          )}
          {items.length === 0 ? (
            <Card>
              <EmptyState
                icon={<Warehouse />}
                title="No stock to track"
                body="Add a product to begin inventory tracking."
              />
            </Card>
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr>
                      <th className={th}>Product</th>
                      <th className={th}>SKU</th>
                      <th className={th}>In stock</th>
                      <th className={th}>Availability</th>
                      {canAdjust && (
                        <th className={th}>
                          <span className="sr-only">Actions</span>
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item) => (
                      <tr key={item.product.id} className={tr}>
                        <td className={td}>
                          <span className="font-medium">{item.product.name}</span>
                        </td>
                        <td className={td}>{item.product.sku}</td>
                        <td className={td}>{item.stockQty}</td>
                        <td className={td}>
                          <StockBadge stock={item.stockQty} lowAt={item.lowStockAt} />
                        </td>
                        {canAdjust && (
                          <td className={td}>
                            <Button size="xs" onClick={() => setAdjusting(item)}>
                              Adjust
                            </Button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      )}
    </>
  );
}
