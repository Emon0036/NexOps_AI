import { ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useBusiness } from '../../app/businessContext.js';
import { formatDay, formatNumber } from '../../shared/lib/format.js';
import { useResource } from '../../shared/lib/useResource.js';
import { Badge } from '../../shared/ui/Badge.jsx';
import { PeriodPicker } from '../../shared/ui/PeriodPicker.jsx';
import { listRecords } from '../operations/operationsApi.js';
import { RecordTable } from './RecordTable.jsx';

const STATE = {
  returned: ['danger', 'Came back'],
  reported: ['warning', 'Reported, not back yet'],
  stock: ['neutral', 'Removed from stock'],
};

const COLUMNS = [
  { header: 'Product', cell: (d) => <span className="font-medium">{d.name}</span> },
  { header: 'SKU', cell: (d) => d.sku || '—' },
  { header: 'Units', cell: (d) => formatNumber(d.units) },
  {
    header: 'Recorded as',
    cell: (d) => <Badge tone={STATE[d.state][0]}>{STATE[d.state][1]}</Badge>,
  },
  {
    header: 'Back in stock',
    cell: (d) => (d.restocked === null ? '—' : d.restocked ? 'Yes' : 'No'),
  },
  { header: 'Order', cell: (d) => d.orderNumber || '—' },
  { header: 'Customer', cell: (d) => d.customerName || '—' },
  {
    header: 'Note',
    cell: (d) => (
      <span className="block max-w-[26ch] truncate" title={d.note ?? undefined}>
        {d.note || '—'}
      </span>
    ),
  },
  { header: 'Date', cell: (d) => formatDay(d.at) },
];

/** Damaged and faulty items in the period, newest first. `period` comes from usePeriod(). */
export function DefectiveProducts({ period }) {
  const { business } = useBusiness();
  const { from, to } = period.range;
  const span = `${from}:${to}`;
  const [paged, setPaged] = useState({ span, page: 1 });
  const page = paged.span === span ? paged.page : 1;
  const resource = useResource(`defects:${business.id}:${span}:${page}`, (s) =>
    listRecords(business.id, 'defects', { from, to, page }, s),
  );
  const summary = resource.data?.summary;
  return (
    <>
      <PeriodPicker period={period} />
      {summary?.units > 0 && (
        <p className="mb-4 text-[13px] text-muted">
          <strong className="text-fg">
            {formatNumber(summary.units)} defective {summary.units === 1 ? 'unit' : 'units'}:
          </strong>{' '}
          {summary.returned} came back, {summary.reported} reported by customers, {summary.stock}{' '}
          removed from stock.
        </p>
      )}
      <RecordTable
        resource={resource}
        columns={COLUMNS}
        rowKey={(d) => d.id}
        noun="entries"
        onPage={(next) => setPaged({ span, page: next })}
        empty={{
          icon: <ShieldCheck />,
          title: 'No defective products in this period',
          body: 'Record a return with the reason “Damaged or faulty”, or remove broken stock in Inventory with a reason such as “Damaged”.',
        }}
      />
    </>
  );
}
