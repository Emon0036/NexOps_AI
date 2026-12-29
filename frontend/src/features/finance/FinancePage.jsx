import { useSearchParams, Link } from 'react-router';
import { Receipt } from 'lucide-react';
import { useState } from 'react';
import { useBusiness } from '../../app/businessContext.js';
import { createExpense, listExpenses } from '../operations/operationsApi.js';
import { useResource } from '../../shared/lib/useResource.js';
import { formatMoney } from '../../shared/lib/money.js';
import { Button } from '../../shared/ui/Button.jsx';
import { Card, PageHeader } from '../../shared/ui/Card.jsx';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states.jsx';
import { td, th, tr } from '../../shared/ui/table.js';

export default function FinancePage() {
  const { business, role } = useBusiness();
  const [params, setParams] = useSearchParams();
  const { from, to } = Object.fromEntries(params);
  const page = Number(params.get('page') || 1);
  const query = from && to ? '?' + new URLSearchParams({ from, to, page }) : '';
  const resource = useResource('expenses:' + business.id + query, (s) =>
    listExpenses(business.id, s, query),
  );
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({
    amount: '',
    category: '',
    expenseDate: new Date().toISOString().slice(0, 10),
    note: '',
  });
  const [saving, setSaving] = useState(false);
  const canWrite = ['owner', 'manager'].includes(role);
  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await createExpense(business.id, { ...form, note: form.note || null });
      setAdding(false);
      setForm({
        amount: '',
        category: '',
        expenseDate: new Date().toISOString().slice(0, 10),
        note: '',
      });
      resource.reload();
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Finance"
        desc="Record and review business expenses."
        actions={
          canWrite ? (
            <Button size="sm" variant="primary" onClick={() => setAdding((v) => !v)}>
              Add expense
            </Button>
          ) : null
        }
      />
      {query && (
        <p className="mb-4 text-sm">
          {from} – {to} ·{' '}
          <Link to="?" className="text-primary">
            Clear filters
          </Link>
        </p>
      )}
      {adding && (
        <Card className="mb-4 p-5">
          <form onSubmit={submit} className="grid gap-3 md:grid-cols-5">
            <input
              aria-label="Expense amount"
              required
              inputMode="decimal"
              className="rounded-ui border border-line px-3 py-2"
              placeholder="Amount"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
            />
            <input
              aria-label="Expense category"
              required
              className="rounded-ui border border-line px-3 py-2"
              placeholder="Category"
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
            />
            <input
              aria-label="Expense date"
              required
              type="date"
              className="rounded-ui border border-line px-3 py-2"
              value={form.expenseDate}
              onChange={(e) => setForm({ ...form, expenseDate: e.target.value })}
            />
            <input
              aria-label="Expense note"
              className="rounded-ui border border-line px-3 py-2"
              placeholder="Note"
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
            />
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving' : 'Save'}
            </Button>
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
            body="Expenses couldn't be loaded."
            action={<Button onClick={resource.reload}>Try again</Button>}
          />
        </Card>
      )}
      {resource.status === 'ready' && resource.data.items.length === 0 && (
        <Card>
          <EmptyState
            icon={<Receipt />}
            title="No expenses yet"
            body="Add expenses to track operating costs. Revenue remains separate."
          />
        </Card>
      )}
      {resource.status === 'ready' && resource.data.items.length > 0 && (
        <Card className="overflow-hidden">
          <div className="px-5 py-3 text-sm font-medium">
            Total expenses: {formatMoney(resource.data.expenseTotal, business.currency)}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={th}>Date</th>
                  <th className={th}>Category</th>
                  <th className={th}>Note</th>
                  <th className={th}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {resource.data.items.map((e) => (
                  <tr key={e.id} className={tr}>
                    <td className={td}>{e.expenseDate}</td>
                    <td className={td}>{e.category}</td>
                    <td className={td}>{e.note || '—'}</td>
                    <td className={td}>{formatMoney(e.amount, business.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {query && resource.data?.total > resource.data?.pageSize && (
        <div className="mt-3 flex gap-2">
          {[-1, 1].map((step) => (
            <Button
              key={step}
              disabled={
                step === -1 ? page <= 1 : page * resource.data.pageSize >= resource.data.total
              }
              onClick={() => setParams({ from, to, page: page + step })}
            >
              {step === -1 ? 'Previous' : 'Next'}
            </Button>
          ))}
        </div>
      )}
    </>
  );
}
