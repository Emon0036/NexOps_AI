import { AlertTriangle, PackageCheck } from 'lucide-react';
import { useEffect } from 'react';
import { getInventoryAlerts } from '../operations/operationsApi.js';
import { formatNumber } from '../../shared/lib/format.js';
import { useResource } from '../../shared/lib/useResource.js';
import { Badge } from '../../shared/ui/Badge.jsx';
import { Button } from '../../shared/ui/Button.jsx';
import { Card, CardHeader } from '../../shared/ui/Card.jsx';
import { ErrorState, Skeleton } from '../../shared/ui/states.jsx';

/** How often open alerts are re-checked while the page is visible. */
export const ALERT_REFRESH_MS = 60_000;

/**
 * Exact, rule-based stock alerts (no AI): out of stock at 0, low at or below each product's own
 * low-stock level. Re-checked every minute, when the tab becomes visible, and whenever
 * `version` changes (after a stock change on this page).
 * @param {{ businessId: string, version?: number, className?: string }} props
 */
export function InventoryAlerts({ businessId, version = 0, className }) {
  const alerts = useResource(`inventory:alerts:${businessId}:${version}`, (signal) =>
    getInventoryAlerts(businessId, signal),
  );
  const { reload } = alerts;

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') reload();
    };
    const timer = setInterval(refresh, ALERT_REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [reload]);

  const counts = alerts.status === 'ready' ? alerts.data.counts : null;
  const total = counts ? counts.outOfStock + counts.lowStock : 0;
  return (
    <Card className={className}>
      <CardHeader
        icon={<AlertTriangle className={total > 0 ? 'text-warning' : 'text-muted'} />}
        title="Stock alerts"
        desc="Exact figures from your products, not AI estimates"
        action={
          counts && (
            <span className="flex gap-1.5">
              <Badge tone={counts.outOfStock > 0 ? 'danger' : 'neutral'}>
                {formatNumber(counts.outOfStock)} out of stock
              </Badge>
              <Badge tone={counts.lowStock > 0 ? 'warning' : 'neutral'}>
                {formatNumber(counts.lowStock)} low
              </Badge>
            </span>
          )
        }
      />
      <div className="px-5 pb-5">
        {alerts.status === 'loading' && <Skeleton className="h-16" />}
        {alerts.status === 'error' && (
          <ErrorState
            body="Stock alerts could not be loaded."
            action={<Button onClick={reload}>Try again</Button>}
          />
        )}
        {alerts.status === 'ready' && alerts.data.alerts.length === 0 && (
          <p className="flex items-center gap-2 text-[13px] text-muted">
            <PackageCheck className="size-4 text-success" aria-hidden="true" />
            Every active product is above its low-stock level.
          </p>
        )}
        {alerts.status === 'ready' && alerts.data.alerts.length > 0 && (
          <ul className="divide-y divide-line" aria-label="Stock alerts">
            {alerts.data.alerts.map((alert) => (
              <li key={alert.productId} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-medium">{alert.name}</span>
                  <span className="text-xs text-muted">{alert.sku}</span>
                </span>
                {alert.level === 'out_of_stock' ? (
                  <Badge tone="danger">Out of stock</Badge>
                ) : (
                  <Badge tone="warning">
                    {formatNumber(alert.stockQty)} left · alert at {formatNumber(alert.lowStockAt)}
                  </Badge>
                )}
              </li>
            ))}
          </ul>
        )}
        {alerts.status === 'ready' && total > alerts.data.alerts.length && (
          <p className="mt-2 text-xs text-muted">
            Showing the first {formatNumber(alerts.data.alerts.length)} of {formatNumber(total)}.
          </p>
        )}
      </div>
    </Card>
  );
}
