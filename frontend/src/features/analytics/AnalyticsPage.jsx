import { BarChart3, Banknote, Receipt, ShoppingCart, Users } from 'lucide-react';
import { useBusiness } from '../../app/businessContext.js';
import { getAnalytics } from '../operations/operationsApi.js';
import { useResource } from '../../shared/lib/useResource.js';
import { formatBDT, formatNumber } from '../../shared/lib/format.js';
import { Button } from '../../shared/ui/Button.jsx';
import { Card, CardHeader, PageHeader } from '../../shared/ui/Card.jsx';
import { Stat } from '../../shared/ui/display.jsx';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states.jsx';

export default function AnalyticsPage() {
  const { business } = useBusiness();
  const resource = useResource(`analytics:${business.id}`, (s) => getAnalytics(business.id, s));
  return (
    <>
      <PageHeader title="Analytics" desc="Real sales and expense totals." />
      {resource.status === 'loading' && (
        <Card>
          <Skeleton className="m-5 h-48" />
        </Card>
      )}
      {resource.status === 'error' && (
        <Card>
          <ErrorState
            body="Analytics couldn't be loaded."
            action={<Button onClick={resource.reload}>Try again</Button>}
          />
        </Card>
      )}
      {resource.status === 'ready' && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat
              label="Paid revenue"
              value={formatBDT(resource.data.revenue)}
              icon={<Banknote />}
            />
            <Stat
              label="Orders"
              value={formatNumber(resource.data.orders)}
              icon={<ShoppingCart />}
            />
            <Stat label="Expenses" value={formatBDT(resource.data.expenses)} icon={<Receipt />} />
            <Stat
              label="Customers"
              value={formatNumber(resource.data.customers)}
              icon={<Users />}
            />
          </div>
          <Card>
            <CardHeader title="Top products" desc="Units sold in recorded orders" />
            {resource.data.topProducts.length === 0 ? (
              <EmptyState
                icon={<BarChart3 />}
                title="No sales data"
                body="Product sales will appear after orders are delivered or paid."
              />
            ) : (
              <ol className="px-5 pb-5">
                {resource.data.topProducts.map((p, i) => (
                  <li
                    key={p.id}
                    className="flex items-center border-b border-line py-2 text-sm last:border-0"
                  >
                    <span className="w-8 text-muted">{i + 1}</span>
                    <span className="min-w-0 flex-1 font-medium">{p.name}</span>
                    <span>{p.sold} sold</span>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </>
      )}
    </>
  );
}
