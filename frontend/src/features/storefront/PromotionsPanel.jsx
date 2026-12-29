import { Tag, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { formatMoney } from '../../shared/lib/money.js';
import { useResource } from '../../shared/lib/useResource.js';
import { Badge } from '../../shared/ui/Badge.jsx';
import { Button } from '../../shared/ui/Button.jsx';
import { Card } from '../../shared/ui/Card.jsx';
import { Field, Input, Select, Toggle } from '../../shared/ui/form.jsx';
import { EmptyState } from '../../shared/ui/states.jsx';
import { useToast } from '../../shared/ui/Toast.jsx';
import { describeAuthError } from '../auth/authErrors.js';
import { FormAlert } from '../auth/FormAlert.jsx';
import { Loaded, PanelHeading } from './PanelParts.jsx';
import {
  deletePromotion,
  listPromotions,
  previewPromotions,
  savePromotion,
  setPromotionStatus,
} from './marketingApi.js';
import { listCollections, listStoreProducts } from './storefrontApi.js';

const BLANK = {
  name: '',
  code: '',
  kind: 'percent',
  amount: '',
  percent: '10',
  maxDiscount: '',
  minSpend: '',
  scope: 'store',
  targets: [],
  startsAt: '',
  endsAt: '',
  timeZone: 'Asia/Dhaka',
  usageLimit: '',
  perCustomerLimit: '',
  stackable: false,
  priority: '100',
};

const toForm = (p) =>
  Object.fromEntries(
    Object.keys(BLANK).map((key) => [
      key,
      p[key] === null ? '' : typeof p[key] === 'number' ? String(p[key]) : p[key],
    ]),
  );

function toBody(f) {
  const or = (value) => (value === '' ? null : value);
  const number = (value) => (value === '' ? null : Number(value));
  return {
    name: f.name,
    code: or(f.code),
    kind: f.kind,
    amount: f.kind === 'fixed' ? or(f.amount) : null,
    percent: f.kind === 'percent' ? or(f.percent) : null,
    maxDiscount: f.kind === 'percent' ? or(f.maxDiscount) : null,
    minSpend: or(f.minSpend),
    scope: f.scope,
    targets: f.scope === 'selected' ? f.targets : [],
    startsAt: or(f.startsAt),
    endsAt: or(f.endsAt),
    timeZone: f.timeZone,
    usageLimit: number(f.usageLimit),
    perCustomerLimit: number(f.perCustomerLimit),
    stackable: f.stackable,
    priority: Number(f.priority),
  };
}

const saving = (p, currency) => {
  if (p.kind === 'free_delivery') return 'Free delivery';
  if (p.kind === 'fixed') return `${formatMoney(p.amount, currency)} off`;
  const cap = p.maxDiscount ? `, up to ${formatMoney(p.maxDiscount, currency)}` : '';
  return `${Number(p.percent)}% off${cap}`;
};

function Targets({ businessId, value, onChange, error }) {
  const [search, setSearch] = useState('');
  const collections = useResource(`store-collections:${businessId}`, (s) =>
    listCollections(businessId, s),
  );
  const products = useResource(`promo-products:${businessId}:${search}`, (s) =>
    listStoreProducts(businessId, { search, visibility: 'visible', page: 1 }, s),
  );
  const has = (type, key) => value.some((t) => t.type === type && t.key === key);
  const toggle = (type, key) =>
    onChange(
      has(type, key)
        ? value.filter((t) => !(t.type === type && t.key === key))
        : [...value, { type, key }],
    );
  const found = products.data?.items ?? [];
  const categories = [...new Set(found.map((p) => p.category).filter(Boolean))];
  const Choice = ({ type, id, children }) => (
    <label className="flex items-center gap-2 text-[13px]">
      <input type="checkbox" checked={has(type, id)} onChange={() => toggle(type, id)} />
      <span className="min-w-0 break-words">{children}</span>
    </label>
  );
  return (
    <fieldset className="rounded-ui border border-line p-3 sm:col-span-2">
      <legend className="px-1 text-[13px] font-bold">
        Applies to any of these ({value.length} chosen)
      </legend>
      <Input
        aria-label="Find products"
        placeholder="Find products by name"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <div className="mt-3 grid max-h-52 gap-2 overflow-y-auto">
        {(collections.data?.collections ?? []).map((c) => (
          <Choice key={`c${c.id}`} type="collection" id={c.id}>
            Collection: {c.name}
          </Choice>
        ))}
        {categories.map((name) => (
          <Choice key={name} type="category" id={name}>
            Category: {name}
          </Choice>
        ))}
        {found.map((p) => (
          <Choice key={p.id} type="product" id={p.id}>
            {p.name}
          </Choice>
        ))}
      </div>
      {error && <p className="mt-2 text-xs text-danger">{error}</p>}
    </fieldset>
  );
}

function PromotionForm({ businessId, currency, initial, onSaved, onCancel }) {
  const { toast } = useToast();
  const [form, setForm] = useState(initial.form);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setErrors({});
    setError('');
    try {
      const data = await savePromotion(businessId, toBody(form), initial.id);
      toast({ title: initial.id ? 'Promotion saved' : 'Promotion saved as a draft' });
      onSaved(data);
    } catch (e) {
      const { message, fields } = describeAuthError(e);
      setErrors(fields);
      setError(message);
      setBusy(false);
    }
  }

  const text = (key, label, extra = {}) => (
    <Field label={label} error={errors[key]} hint={extra.hint} optional={extra.optional} key={key}>
      {(ids) => (
        <Input
          {...ids}
          type={extra.type}
          inputMode={extra.inputMode}
          value={form[key]}
          onChange={set(key)}
        />
      )}
    </Field>
  );
  const money = { inputMode: 'decimal', optional: true };

  return (
    <Card>
      <PanelHeading title={initial.id ? 'Edit promotion' : 'New promotion'} />
      <form onSubmit={submit} className="grid gap-4 p-5 sm:grid-cols-2" noValidate>
        <FormAlert>{error}</FormAlert>
        {text('name', 'Name')}
        {text('code', 'Coupon code', {
          optional: true,
          hint: 'Leave empty to apply automatically.',
        })}
        <Field label="Saving">
          {(ids) => (
            <Select {...ids} value={form.kind} onChange={set('kind')}>
              <option value="percent">Percentage off</option>
              <option value="fixed">Fixed amount off</option>
              <option value="free_delivery">Free delivery</option>
            </Select>
          )}
        </Field>
        {form.kind === 'percent' && text('percent', 'Percentage', { inputMode: 'decimal' })}
        {form.kind === 'percent' && text('maxDiscount', `Largest discount (${currency})`, money)}
        {form.kind === 'fixed' && text('amount', `Amount (${currency})`, { inputMode: 'decimal' })}
        {text('minSpend', `Minimum spend (${currency})`, money)}
        <Field label="Which items">
          {(ids) => (
            <Select {...ids} value={form.scope} onChange={set('scope')}>
              <option value="store">Everything in the store</option>
              <option value="selected">Selected items</option>
            </Select>
          )}
        </Field>
        {form.scope === 'selected' && (
          <Targets
            businessId={businessId}
            value={form.targets}
            onChange={(targets) => setForm((f) => ({ ...f, targets }))}
            error={errors.targets}
          />
        )}
        {text('startsAt', 'Starts', { type: 'datetime-local', optional: true })}
        {text('endsAt', 'Ends', { type: 'datetime-local', optional: true })}
        {text('timeZone', 'Time zone', { hint: 'For example Asia/Dhaka.' })}
        {text('usageLimit', 'Total uses', { inputMode: 'numeric', optional: true })}
        {text('perCustomerLimit', 'Uses per customer', {
          inputMode: 'numeric',
          optional: true,
          hint: 'Only signed-in customers can use an offer with this limit.',
        })}
        {text('priority', 'Order when combined', {
          inputMode: 'numeric',
          hint: 'Lower numbers apply first.',
        })}
        <div className="flex items-start gap-3 sm:col-span-2">
          <Toggle
            label="Can be combined"
            checked={form.stackable}
            onChange={(stackable) => setForm((f) => ({ ...f, stackable }))}
          />
          <p className="text-[13px]">
            <span className="font-medium">Can be combined</span>
            <span className="block text-muted">
              Combinable offers add up. An offer that cannot be combined is used alone, and only
              when it saves the shopper more.
            </span>
          </p>
        </div>
        <div className="flex gap-2 sm:col-span-2">
          <Button type="submit" variant="primary" loading={busy}>
            {initial.id ? 'Save promotion' : 'Save draft'}
          </Button>
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}

const REASONS = {
  unknown_code: 'No campaign has this code.',
  not_started: 'It has not started.',
  expired: 'It has ended.',
  used_up: 'All uses are taken.',
  customer_limit: 'This customer has no uses left.',
  sign_in: 'The shopper has to sign in to use it.',
  no_eligible_items: 'No item in the basket qualifies.',
  min_spend: 'The basket is below the minimum spend.',
  better_offer_applied: 'Another offer saves more.',
};

function Preview({ businessId }) {
  const products = useResource(`promo-preview-products:${businessId}`, (s) =>
    listStoreProducts(businessId, { search: '', visibility: 'visible', page: 1 }, s),
  );
  const [quantities, setQuantities] = useState({});
  const [code, setCode] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const list = products.data?.items ?? [];

  async function run(event) {
    event.preventDefault();
    const items = Object.entries(quantities)
      .map(([slug, quantity]) => ({ slug, quantity: Number(quantity) }))
      .filter((i) => i.quantity > 0);
    setError('');
    setResult(null);
    if (!items.length) return setError('Give at least one product a quantity.');
    setBusy(true);
    try {
      setResult(await previewPromotions(businessId, { items, ...(code.trim() ? { code } : {}) }));
    } catch (e) {
      setError(describeAuthError(e).message);
    }
    setBusy(false);
  }
  const money = (v) => formatMoney(v, result.currency);

  return (
    <Card>
      <PanelHeading title="Test a basket">
        See what your drafts and active offers would do, calculated by the server from current
        prices. No order is placed.
      </PanelHeading>
      <form onSubmit={run} className="grid gap-3 p-5">
        <FormAlert>{error}</FormAlert>
        {list.length === 0 && (
          <p className="text-[13px] text-muted">Show a product in the store to test with it.</p>
        )}
        <div className="grid max-h-52 gap-2 overflow-y-auto">
          {list.map((p) => (
            <label key={p.id} className="flex items-center justify-between gap-3 text-[13px]">
              <span className="min-w-0 truncate">{p.name}</span>
              <span className="w-20 shrink-0">
                <Input
                  type="number"
                  min="0"
                  max="10"
                  aria-label={`Quantity of ${p.name}`}
                  value={quantities[p.slug] ?? ''}
                  onChange={(e) => setQuantities((q) => ({ ...q, [p.slug]: e.target.value }))}
                />
              </span>
            </label>
          ))}
        </div>
        <Field label="Coupon code" optional>
          {(ids) => <Input {...ids} value={code} onChange={(e) => setCode(e.target.value)} />}
        </Field>
        <div>
          <Button type="submit" loading={busy}>
            Calculate
          </Button>
        </div>
        {result && (
          <dl className="grid gap-1 border-t border-line pt-3 text-[13px]" role="status">
            {[
              ['Subtotal', money(result.subtotal)],
              ['Discount', `− ${money(result.discount)}`],
              ['Delivery', money(result.deliveryFee)],
              ['Total', money(result.total)],
            ].map(([label, value]) => (
              <div key={label} className="flex justify-between gap-3">
                <dt>{label}</dt>
                <dd className="font-medium tabular-nums">{value}</dd>
              </div>
            ))}
            <p className="text-muted">
              {result.applied.length
                ? `Applied: ${result.applied.map((a) => a.name).join(', ')}`
                : 'No campaign applied.'}
            </p>
            {result.coupon && !result.coupon.applied && (
              <p className="text-muted">{REASONS[result.coupon.reason]}</p>
            )}
          </dl>
        )}
      </form>
    </Card>
  );
}

/** What an owner can do next with a promotion, by its status. */
const NEXT_STATUS = {
  draft: [
    ['active', 'Activate', 'Promotion is live'],
    ['archived', 'Archive', 'Archived'],
  ],
  active: [['paused', 'Pause', 'Promotion paused']],
  paused: [
    ['active', 'Activate', 'Promotion is live'],
    ['archived', 'Archive', 'Archived'],
  ],
  archived: [['draft', 'Restore', 'Restored as a draft']],
};
const STATUS_BADGE = {
  draft: ['neutral', 'Draft'],
  active: ['success', 'Active'],
  paused: ['warning', 'Paused'],
  archived: ['neutral', 'Archived'],
};

function usesText(p, used = 0) {
  if (p.usageLimit) return ` Used ${used} of ${p.usageLimit}.`;
  return used ? ` Used ${used} ${used === 1 ? 'time' : 'times'}.` : '';
}

export function PromotionsPanel({ businessId, canManage }) {
  const { toast } = useToast();
  const resource = useResource(`promotions:${businessId}`, (s) => listPromotions(businessId, s));
  const [editing, setEditing] = useState(null);

  async function change(action, title) {
    try {
      resource.setData(await action());
      toast({ title });
    } catch (e) {
      toast({ title: describeAuthError(e).message, tone: 'error' });
    }
  }

  return (
    <Loaded resource={resource} what="Promotions">
      {({ promotions, currency, uses = {} }) => (
        <div className="grid gap-5">
          <p className="rounded-ui border border-line bg-surface-2 px-4 py-3 text-[13px]">
            Active offers apply at checkout between their start and end times. Drafts and paused
            offers do nothing. All amounts are in {currency}.
          </p>
          {editing && (
            <PromotionForm
              key={editing.id ?? 'new'}
              businessId={businessId}
              currency={currency}
              initial={editing}
              onSaved={(data) => {
                resource.setData(data);
                setEditing(null);
              }}
              onCancel={() => setEditing(null)}
            />
          )}
          <Card className="overflow-hidden">
            <PanelHeading
              title="Promotions and coupons"
              action={
                canManage && (
                  <Button variant="primary" onClick={() => setEditing({ form: BLANK })}>
                    New promotion
                  </Button>
                )
              }
            />
            {promotions.length === 0 ? (
              <EmptyState
                icon={<Tag />}
                title="No promotions yet"
                body="Write a coupon or an automatic saving as a draft."
                headingLevel="h3"
              />
            ) : (
              <ul className="m-0 list-none p-0" aria-label="Promotions">
                {promotions.map((p) => (
                  <li
                    key={p.id}
                    className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3 first:border-t-0"
                  >
                    <div className="min-w-0 flex-1 basis-52">
                      <p className="text-[13px] font-medium break-words">{p.name}</p>
                      <p className="text-xs break-words text-muted">
                        {saving(p, currency)}. {p.code ? `Code ${p.code}` : 'Automatic'}.
                        {p.endsAt && ` Ends ${p.endsAt.replace('T', ' ')} ${p.timeZone}.`}
                        {usesText(p, uses[p.id])}
                      </p>
                    </div>
                    <Badge tone={p.expired ? 'neutral' : STATUS_BADGE[p.status][0]}>
                      {p.expired ? 'Expired' : STATUS_BADGE[p.status][1]}
                    </Badge>
                    {canManage && (
                      <>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setEditing({ id: p.id, form: toForm(p) })}
                        >
                          Edit
                        </Button>
                        {NEXT_STATUS[p.status].map(([status, label, done]) => (
                          <Button
                            key={status}
                            variant="ghost"
                            size="sm"
                            aria-label={`${label} ${p.name}`}
                            onClick={() =>
                              change(() => setPromotionStatus(businessId, p.id, status), done)
                            }
                          >
                            {label}
                          </Button>
                        ))}
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Delete ${p.name}`}
                          onClick={() =>
                            change(() => deletePromotion(businessId, p.id), 'Promotion deleted')
                          }
                        >
                          <Trash2 aria-hidden="true" />
                        </Button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Preview businessId={businessId} />
        </div>
      )}
    </Loaded>
  );
}
