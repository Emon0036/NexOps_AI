import { PackageCheck } from 'lucide-react';
import { useState } from 'react';
import { formatDate } from '../../shared/lib/format.js';
import { useResource } from '../../shared/lib/useResource.js';
import { Button } from '../../shared/ui/Button.jsx';
import { Card } from '../../shared/ui/Card.jsx';
import { Select } from '../../shared/ui/form.jsx';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states.jsx';
import { OrderStatusBadge } from '../../shared/ui/statusBadges.jsx';
import { td, th, tr } from '../../shared/ui/table.js';
import { useToast } from '../../shared/ui/Toast.jsx';
import { describeAuthError } from '../auth/authErrors.js';
import { listFulfillment, setLinePacked } from '../operations/operationsApi.js';
import { optionText } from '../store/checkoutModel.js';

const PACKABLE = new Set(['pending', 'confirmed', 'processing']);

/**
 * Lines this business stocks on orders of another store of the same owner: what to pack, and
 * nothing about the buyer or the money.
 */
export function SuppliedLines({ businessId, canWrite, stores = [] }) {
  const { toast } = useToast();
  const [state, setState] = useState('open');
  const [storeId, setStoreId] = useState('');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(null);
  const list = useResource(`supplied:${businessId}:${state}:${storeId}:${page}`, (s) =>
    listFulfillment(businessId, { state, page, ...(storeId ? { storeId } : {}) }, s),
  );

  async function pack(item, packed) {
    setBusy(item.id);
    try {
      await setLinePacked(businessId, item.id, packed);
      toast({ title: packed ? `${item.sku} marked packed` : `${item.sku} marked not packed` });
      list.reload();
    } catch (error) {
      toast({ title: describeAuthError(error).message, tone: 'error' });
    }
    setBusy(null);
  }

  const { items = [], total = 0, pageSize = 20 } = list.data ?? {};
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-prose text-[13px] text-muted">
          Items another of your stores sold from this business&apos;s stock. The store that sold
          them handles the customer, the payment and the delivery.
        </p>
        <div className="flex flex-wrap gap-2 [&>*]:w-44">
          {stores.length > 1 && (
            <Select
              aria-label="Selling store"
              value={storeId}
              onChange={(e) => {
                setStoreId(e.target.value);
                setPage(1);
              }}
            >
              <option value="">Any store</option>
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          )}
          <Select
            aria-label="Items to show"
            value={state}
            onChange={(e) => {
              setState(e.target.value);
              setPage(1);
            }}
          >
            <option value="open">Not shipped yet</option>
            <option value="all">All items</option>
          </Select>
        </div>
      </div>
      <Card className="overflow-hidden">
        {list.status === 'loading' && <Skeleton className="m-5 h-40" />}
        {list.status === 'error' && (
          <ErrorState
            body="These items couldn't be loaded."
            action={<Button onClick={list.reload}>Try again</Button>}
          />
        )}
        {list.status === 'ready' && items.length === 0 && (
          <EmptyState
            icon={<PackageCheck />}
            title={state === 'open' ? 'Nothing waiting to ship' : 'No items yet'}
            body="Items sold through your other stores appear here."
          />
        )}
        {items.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={th}>Item</th>
                  <th className={th}>Qty</th>
                  <th className={th}>Sold by</th>
                  <th className={th}>Order</th>
                  <th className={th}>Status</th>
                  <th className={th}>
                    <span className="sr-only">Packing</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id} className={tr}>
                    <td className={td}>
                      <span className="font-medium">{item.name}</span>
                      <span className="block text-xs text-muted">
                        {[item.sku, optionText(item.options)].filter(Boolean).join(', ')}
                      </span>
                    </td>
                    <td className={td}>
                      {item.quantity}
                      {item.returnedQuantity > 0 && (
                        <span className="block text-xs text-muted">
                          {item.returnedQuantity} returned
                        </span>
                      )}
                    </td>
                    <td className={td}>{item.store}</td>
                    <td className={td}>
                      <span className="whitespace-nowrap">{item.orderNumber}</span>
                      <span className="block text-xs text-muted">
                        {formatDate(item.placedAt, true)}
                      </span>
                    </td>
                    <td className={td}>
                      <OrderStatusBadge status={item.orderStatus} />
                    </td>
                    <td className={`${td} whitespace-nowrap`}>
                      {canWrite && PACKABLE.has(item.orderStatus) ? (
                        <Button
                          size="xs"
                          variant={item.packedAt ? 'ghost' : 'secondary'}
                          loading={busy === item.id}
                          onClick={() => pack(item, !item.packedAt)}
                          aria-label={`${item.packedAt ? 'Mark not packed' : 'Mark packed'}: ${item.name}, ${item.orderNumber}`}
                        >
                          {item.packedAt ? 'Packed. Undo' : 'Mark packed'}
                        </Button>
                      ) : item.packedAt ? (
                        'Packed'
                      ) : (
                        ''
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {total > pageSize && (
        <div className="mt-3 flex gap-2">
          <Button disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <Button disabled={page * pageSize >= total} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </div>
      )}
    </>
  );
}
