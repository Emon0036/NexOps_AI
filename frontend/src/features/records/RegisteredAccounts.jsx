import { UserCheck } from 'lucide-react';
import { useState } from 'react';
import { useBusiness } from '../../app/businessContext.js';
import { formatDate, formatDay, formatNumber } from '../../shared/lib/format.js';
import { useResource } from '../../shared/lib/useResource.js';
import { Badge } from '../../shared/ui/Badge.jsx';
import { listRecords } from '../operations/operationsApi.js';
import { RecordSearch, RecordTable } from './RecordTable.jsx';

const COLUMNS = [
  {
    header: 'Name',
    cell: (a) => (
      <span className="inline-flex items-center gap-2 font-medium">
        {a.name}
        {a.status === 'disabled' && <Badge tone="danger">Disabled</Badge>}
      </span>
    ),
  },
  { header: 'Email', cell: (a) => a.email },
  {
    header: 'Email confirmed',
    cell: (a) =>
      a.emailConfirmed ? <Badge tone="success">Confirmed</Badge> : <Badge>Not yet</Badge>,
  },
  { header: 'Phone', cell: (a) => a.phone || '—' },
  { header: 'Registered', cell: (a) => formatDay(a.registeredAt) },
  {
    header: 'Last sign-in',
    cell: (a) => (a.lastSignInAt ? formatDate(a.lastSignInAt, true) : '—'),
  },
  {
    header: 'Orders',
    cell: (a) =>
      formatNumber(a.orders) + (a.cancelledOrders > 0 ? ` (${a.cancelledOrders} cancelled)` : ''),
  },
];

/** People with a sign-in on the store website. Owners and managers only. */
export function RegisteredAccounts() {
  const { business } = useBusiness();
  const [{ search, page }, setQuery] = useState({ search: '', page: 1 });
  const resource = useResource(`accounts:${business.id}:${search}:${page}`, (s) =>
    listRecords(business.id, 'customer-accounts', { search, page }, s),
  );
  return (
    <>
      <div className="mb-4">
        <RecordSearch
          label="Search registered accounts"
          placeholder="Name, email or phone"
          onSearch={(value) => setQuery({ search: value, page: 1 })}
        />
      </div>
      <RecordTable
        resource={resource}
        columns={COLUMNS}
        rowKey={(a) => a.id}
        noun="accounts"
        onPage={(next) => setQuery({ search, page: next })}
        empty={{
          icon: <UserCheck />,
          title: search ? 'No accounts match this search' : 'No registered accounts yet',
          body: search
            ? 'Check the spelling or search by email.'
            : 'People appear here as soon as they register on your store website.',
        }}
      />
    </>
  );
}
