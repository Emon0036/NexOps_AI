import { ShoppingCart } from 'lucide-react';
import { useBusiness } from '../../app/businessContext.js';
import { changeOrderStatus, listOrders } from '../operations/operationsApi.js';
import { useResource } from '../../shared/lib/useResource.js';
import { formatBDT, formatDate } from '../../shared/lib/format.js';
import { Badge } from '../../shared/ui/Badge.jsx';
import { Button } from '../../shared/ui/Button.jsx';
import { Card, PageHeader } from '../../shared/ui/Card.jsx';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states.jsx';
import { td, th, tr } from '../../shared/ui/table.js';

export default function OrdersPage() {
  const { business, role } = useBusiness();
  const resource = useResource(`orders:${business.id}`, (s) => listOrders(business.id, s));
  const canWrite = ['owner', 'manager'].includes(role);
  const advance = async (order, status) => {
    await changeOrderStatus(business.id, order.id, status);
    resource.reload();
  };
  const nextStatus = {
    pending: ['confirmed', 'cancelled'],
    confirmed: ['processing', 'cancelled'],
    processing: ['shipped', 'cancelled'],
    shipped: ['delivered', 'returned'],
    delivered: ['returned'],
  };
  return (
    <>
      <PageHeader title="Orders" desc="Track and update real orders." />
      {resource.status === 'loading' && (
        <Card>
          <Skeleton className="m-5 h-48" />
        </Card>
      )}
      {resource.status === 'error' && (
        <Card>
          <ErrorState
            body="Orders couldn't be loaded."
            action={<Button onClick={resource.reload}>Try again</Button>}
          />
        </Card>
      )}
      {resource.status === 'ready' && resource.data.items.length === 0 && (
        <Card>
          <EmptyState
            icon={<ShoppingCart />}
            title="No orders yet"
            body="Orders created in this workspace will appear here."
          />
        </Card>
      )}
      {resource.status === 'ready' && resource.data.items.length > 0 && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={th}>Order</th>
                  <th className={th}>Customer</th>
                  <th className={th}>Date</th>
                  <th className={th}>Payment</th>
                  <th className={th}>Status</th>
                  <th className={th}>Total</th>
                  {canWrite && (
                    <th className={th}>
                      <span className="sr-only">Actions</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {resource.data.items.map((o) => (
                  <tr key={o.id} className={tr}>
                    <td className={td}>
                      <span className="font-medium">{o.orderNumber}</span>
                    </td>
                    <td className={td}>{o.customerName || o.customerId}</td>
                    <td className={td}>{formatDate(o.createdAt, true)}</td>
                    <td className={td}>
                      <Badge>{o.paymentStatus}</Badge>
                    </td>
                    <td className={td}>
                      <Badge>{o.status}</Badge>
                    </td>
                    <td className={td}>{formatBDT(o.total)}</td>
                    {canWrite && (
                      <td className={td}>
                        <div className="flex gap-1">
                          {(nextStatus[o.status] || []).slice(0, 2).map((status) => (
                            <Button key={status} size="xs" onClick={() => advance(o, status)}>
                              {status}
                            </Button>
                          ))}
                        </div>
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
  );
}
