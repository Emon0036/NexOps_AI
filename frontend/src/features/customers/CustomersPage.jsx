import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useBusiness } from '../../app/businessContext.js';
import { Button } from '../../shared/ui/Button.jsx';
import { PageHeader } from '../../shared/ui/Card.jsx';
import { Tabs } from '../../shared/ui/Tabs.jsx';
import { CancelledOrders } from '../records/CancelledOrders.jsx';
import { DownloadButton } from '../records/DownloadButton.jsx';
import { RegisteredAccounts } from '../records/RegisteredAccounts.jsx';
import { CustomerList } from './CustomerList.jsx';

const VIEWS = [
  { value: 'customers', label: 'Customers', file: 'customers' },
  { value: 'accounts', label: 'Registered accounts', file: 'accounts' },
  { value: 'cancelled', label: 'Cancelled orders', file: 'cancellations' },
];
const DESCRIPTIONS = {
  customers: 'People who have ordered from this business, with their order history.',
  accounts:
    'People who registered on your store website, whether or not they have ordered. Personal information: share it only with people who need it.',
  cancelled:
    'Customers whose orders were cancelled after they were placed. Those who cancel most come first.',
};

export default function CustomersPage() {
  const { role } = useBusiness();
  const [params, setParams] = useSearchParams();
  const [adding, setAdding] = useState(false);
  // Registered accounts, cancellations and downloads are for owners and managers.
  const canManage = ['owner', 'manager'].includes(role);
  const view = (canManage && VIEWS.find((v) => v.value === params.get('view'))) || VIEWS[0];
  return (
    <>
      <PageHeader
        title="Customers"
        desc={DESCRIPTIONS[view.value]}
        actions={
          canManage ? (
            <>
              <DownloadButton kind={view.file} />
              {view.value === 'customers' && (
                <Button
                  size="sm"
                  variant="primary"
                  icon={<Plus />}
                  onClick={() => setAdding((v) => !v)}
                >
                  Add customer
                </Button>
              )}
            </>
          ) : null
        }
      />
      {canManage && (
        <Tabs
          className="mb-4"
          label="Customer lists"
          options={VIEWS}
          value={view.value}
          onChange={(value) => setParams(value === 'customers' ? {} : { view: value })}
        />
      )}
      {view.value === 'customers' && (
        <CustomerList adding={adding} onAdded={() => setAdding(false)} />
      )}
      {view.value === 'accounts' && <RegisteredAccounts />}
      {view.value === 'cancelled' && <CancelledOrders />}
    </>
  );
}
