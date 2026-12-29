import { Layers, Shapes, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { describeAuthError } from '../auth/authErrors.js';
import { FormAlert } from '../auth/FormAlert.jsx';
import { useResource } from '../../shared/lib/useResource.js';
import { Button } from '../../shared/ui/Button.jsx';
import { Card } from '../../shared/ui/Card.jsx';
import { Field, Input, Toggle } from '../../shared/ui/form.jsx';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states.jsx';
import { useToast } from '../../shared/ui/Toast.jsx';
import {
  createCollection,
  createFamily,
  deleteCollection,
  deleteFamily,
  formatMoney,
  listCollections,
  listFamilies,
  updateCollection,
} from './storefrontApi.js';

function Loading() {
  return (
    <Card>
      <Skeleton className="m-5 h-32" />
    </Card>
  );
}

function Failed({ what, onRetry }) {
  return (
    <Card>
      <ErrorState
        body={`${what} couldn't be loaded.`}
        action={<Button onClick={onRetry}>Try again</Button>}
      />
    </Card>
  );
}

function Collections({ businessId, canEdit }) {
  const { toast } = useToast();
  const resource = useResource(`store-collections:${businessId}`, (s) =>
    listCollections(businessId, s),
  );
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [busyId, setBusyId] = useState(null);

  async function create(event) {
    event.preventDefault();
    setPending(true);
    setErrors({});
    setError('');
    try {
      const { collection } = await createCollection(businessId, {
        name,
        ...(slug.trim() ? { slug } : {}),
      });
      toast({ title: `${collection.name} created` });
      setName('');
      setSlug('');
      resource.reload();
    } catch (e) {
      const { message, fields } = describeAuthError(e);
      setErrors(fields);
      setError(message);
    }
    setPending(false);
  }

  async function change(collection, action, message) {
    setBusyId(collection.id);
    try {
      await action();
      toast({ title: message });
      resource.reload();
    } catch (e) {
      toast({ title: describeAuthError(e).message, tone: 'error' });
    }
    setBusyId(null);
  }

  if (resource.status === 'loading') return <Loading />;
  if (resource.status === 'error') return <Failed what="Collections" onRetry={resource.reload} />;
  const items = resource.data.collections;

  return (
    <Card className="overflow-hidden">
      <div className="border-b border-line px-5 py-4">
        <h2 className="font-head text-[17px] leading-snug font-semibold">Collections</h2>
        <p className="mt-1 text-[13px] text-muted">
          Group products for shoppers, such as Clothing, Perfume or Gifts. A product can be in
          several collections.
        </p>
      </div>
      {items.length === 0 ? (
        <EmptyState
          icon={<Layers />}
          title="No collections yet"
          body="Create a collection, then add products to it from the Products tab."
          headingLevel="h3"
        />
      ) : (
        <ul className="m-0 list-none p-0" aria-label="Collections">
          {items.map((c) => (
            <li
              key={c.id}
              className="flex items-center gap-3 border-t border-line px-5 py-3 first:border-t-0"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium">{c.name}</div>
                <div className="truncate text-xs text-muted">
                  {`…/collections/${c.slug}, ${c.itemCount} ${c.itemCount === 1 ? 'item' : 'items'}`}
                </div>
              </div>
              <Toggle
                label={`Show ${c.name} in the store`}
                checked={c.visible}
                disabled={!canEdit || busyId === c.id}
                onChange={(visible) =>
                  change(
                    c,
                    () => updateCollection(businessId, c.id, { visible }),
                    visible ? `${c.name} shown` : `${c.name} hidden`,
                  )
                }
              />
              {canEdit && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Delete ${c.name}`}
                  disabled={busyId === c.id}
                  onClick={() =>
                    change(c, () => deleteCollection(businessId, c.id), `${c.name} deleted`)
                  }
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <form onSubmit={create} className="flex flex-col gap-3 border-t border-line px-5 py-4">
          {error && <FormAlert message={error} />}
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <Field label="New collection" error={errors.name}>
              {(ids) => (
                <Input
                  {...ids}
                  maxLength={120}
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              )}
            </Field>
            <Field label="Address" optional error={errors.slug}>
              {(ids) => (
                <Input
                  {...ids}
                  maxLength={80}
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="From the name"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                />
              )}
            </Field>
            <Button type="submit" loading={pending} disabled={!name.trim()}>
              Create collection
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

function Families({ businessId, currency, canEdit }) {
  const { toast } = useToast();
  const resource = useResource(`store-families:${businessId}`, (s) => listFamilies(businessId, s));
  const [name, setName] = useState('');
  const [optionText, setOptionText] = useState('');
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function create(event) {
    event.preventDefault();
    setPending(true);
    setErrors({});
    setError('');
    try {
      const optionNames = optionText
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean);
      const { family } = await createFamily(businessId, { name, optionNames });
      toast({ title: `${family.name} created` });
      setName('');
      setOptionText('');
      resource.reload();
    } catch (e) {
      const { message, fields } = describeAuthError(e);
      setErrors(fields);
      setError(message);
    }
    setPending(false);
  }

  async function remove(family) {
    try {
      await deleteFamily(businessId, family.id);
      toast({ title: `${family.name} deleted` });
      resource.reload();
    } catch (e) {
      toast({ title: describeAuthError(e).message, tone: 'error' });
    }
  }

  if (resource.status === 'loading') return <Loading />;
  if (resource.status === 'error')
    return <Failed what="Variant groups" onRetry={resource.reload} />;
  const items = resource.data.families;
  const range = (t) =>
    t.priceMin === null
      ? 'No active variants'
      : t.priceMin === t.priceMax
        ? formatMoney(t.priceMin, currency)
        : `${formatMoney(t.priceMin, currency)} to ${formatMoney(t.priceMax, currency)}`;

  return (
    <Card className="overflow-hidden">
      <div className="border-b border-line px-5 py-4">
        <h2 className="font-head text-[17px] leading-snug font-semibold">Variant groups</h2>
        <p className="mt-1 text-[13px] text-muted">
          One product in several sizes, colours or volumes. Each variant is an existing SKU with its
          own price and stock; the totals below are added up from them.
        </p>
      </div>
      {items.length === 0 ? (
        <EmptyState
          icon={<Shapes />}
          title="No variant groups yet"
          body="Create a group with its options, then choose it when you edit each SKU."
          headingLevel="h3"
        />
      ) : (
        <ul className="m-0 list-none p-0" aria-label="Variant groups">
          {items.map((f) => (
            <li
              key={f.id}
              className="flex items-center gap-3 border-t border-line px-5 py-3 first:border-t-0"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium">{f.name}</div>
                <div className="tabular text-xs text-muted">
                  {`${f.optionNames.join(', ')}. ${f.totals.variantCount} ${f.totals.variantCount === 1 ? 'variant' : 'variants'}, ${f.totals.stockQty} in stock, ${range(f.totals)}`}
                </div>
              </div>
              {canEdit && f.totals.variantCount === 0 && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Delete ${f.name}`}
                  onClick={() => remove(f)}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <form onSubmit={create} className="flex flex-col gap-3 border-t border-line px-5 py-4">
          {error && <FormAlert message={error} />}
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <Field label="New variant group" error={errors.name}>
              {(ids) => (
                <Input
                  {...ids}
                  maxLength={160}
                  placeholder="Classic shirt"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              )}
            </Field>
            <Field label="Options" hint="Up to 3, separated by commas" error={errors.optionNames}>
              {(ids) => (
                <Input
                  {...ids}
                  maxLength={100}
                  placeholder="Size, Color"
                  value={optionText}
                  onChange={(e) => setOptionText(e.target.value)}
                />
              )}
            </Field>
            <Button type="submit" loading={pending} disabled={!name.trim() || !optionText.trim()}>
              Create group
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

/** Store collections and variant groups. Owners and managers edit; others read. */
export function CollectionsPanel({ businessId, currency, canEdit }) {
  return (
    <div className="flex flex-col gap-5">
      <Collections businessId={businessId} canEdit={canEdit} />
      <Families businessId={businessId} currency={currency} canEdit={canEdit} />
    </div>
  );
}
