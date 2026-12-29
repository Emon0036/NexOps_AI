import { ShoppingBag } from 'lucide-react';
import { useState } from 'react';
import { useBusiness } from '../../app/businessContext.js';
import { formatDay, formatNumber } from '../../shared/lib/format.js';
import { formatMoney } from '../../shared/lib/money.js';
import { useResource } from '../../shared/lib/useResource.js';
import { PeriodPicker } from '../../shared/ui/PeriodPicker.jsx';
import { listRecords } from '../operations/operationsApi.js';
import { RecordTable } from './RecordTable.jsx';

const money = (value, currency) =>
  value === null ? 'Mixed currencies' : formatMoney(value, currency ?? undefined);

const COLUMNS = [
  { header: 'Product', cell: (p) => <span className="font-medium">{p.name}</span> },
  { header: 'SKU', cell: (p) => p.sku || '—' },
  { header: 'Category', cell: (p) => p.category || '—' },
  { header: 'Units sold', cell: (p) => formatNumber(p.units) },
  { header: 'Returned', cell: (p) => formatNumber(p.returned) },
  { header: 'Orders', cell: (p) => formatNumber(p.orders) },
  { header: 'Sales value', cell: (p) => money(p.value, p.currency) },
  { header: 'Last sold', cell: (p) => formatDay(p.lastSoldAt) },
];

/** What sold in the period, best sellers first. `period` comes from usePeriod(). */
export function SoldProducts({ period }) {
  const { business } = useBusiness();
  const { from, to } = period.range;
  const span = `${from}:${to}`;
  const [paged, setPaged] = useState({ span, page: 1 });
  const page = paged.span === span ? paged.page : 1;
  const resource = useResource(`sold:${business.id}:${span}:${page}`, (s) =>
    listRecords(business.id, 'sold-products', { from, to, page }, s),
  );
  const summary = resource.data?.summary;
  return (
    <>
      <PeriodPicker period={period} />
      {summary?.units > 0 && (
        <p className="mb-4 max-w-[95ch] text-[13px] text-muted">
          <strong className="text-fg">
            {formatNumber(summary.units)} {summary.units === 1 ? 'unit' : 'units'} sold for{' '}
            {money(summary.value, summary.currency)}.
          </strong>{' '}
          Returned items are taken off; discounts are deducted and delivery is not included.
        </p>
      )}
      <RecordTable
        resource={resource}
        columns={COLUMNS}
        rowKey={(p) => p.productId}
        noun="products"
        onPage={(next) => setPaged({ span, page: next })}
        empty={{
          icon: <ShoppingBag />,
          title: 'Nothing sold in this period',
          body: 'Choose a longer period, or check Orders for cancelled and returned orders.',
        }}
      />
    </>
  );
}
