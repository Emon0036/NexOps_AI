import { Banknote, Check, CircleCheck, Lock, Store, Truck } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { formatMoney } from '../../shared/lib/money.js';
import { Field } from './account/AccountFields.jsx';
import { STEPS } from './checkoutModel.js';
import { OrderLines } from './CheckoutSummary.jsx';
import { useStore } from './StoreContext.js';

export function StepList({ step, onStep }) {
  return (
    <ol className="n-steps" aria-label="Checkout steps">
      {STEPS.map((label, i) => {
        const n = i + 1;
        const done = n < step;
        const state = n === step ? 'now' : done ? 'done' : undefined;
        const body = (
          <>
            <span className="n-step-n">{done ? <Check size={16} aria-hidden="true" /> : n}</span>
            <span>{label}</span>
          </>
        );
        return (
          <li key={label} aria-current={n === step ? 'step' : undefined}>
            {done ? (
              <button
                type="button"
                className="n-step"
                data-state={state}
                onClick={() => onStep(n)}
                aria-label={`Back to ${label.toLowerCase()}`}
              >
                {body}
              </button>
            ) : (
              <span className="n-step" data-state={state}>
                {body}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** One step's panel. Its heading takes focus when the shopper moves to it. */
function Panel({ title, children, moved }) {
  const heading = useRef(null);
  useEffect(() => {
    if (moved) heading.current?.focus({ preventScroll: true });
  }, [moved]);
  return (
    <section className="n-panel">
      <h2 ref={heading} tabIndex={-1} className="s-head n-h3 outline-none">
        {title}
      </h2>
      <div className="mt-5 grid gap-5">{children}</div>
    </section>
  );
}

function Actions({ onBack, children }) {
  return (
    <div className="flex flex-wrap gap-3">
      {onBack && (
        <button type="button" className="s-btn-quiet" onClick={onBack}>
          Back
        </button>
      )}
      {children}
    </div>
  );
}

function SavedAddresses({ addresses, chosen, onChoose }) {
  if (!addresses.length) return null;
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-bold">Use a saved address</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        {addresses.map((address) => (
          <label key={address.id} className="n-pay !items-start text-sm">
            <input
              type="radio"
              name="saved-address"
              className="mt-0.5 size-4 shrink-0"
              checked={chosen === address.id}
              onChange={() => onChoose(address)}
            />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <span className="block">{address.label ?? address.recipientName}</span>
              <span className="s-muted block font-medium">
                {[address.line, address.area, address.city].filter(Boolean).join(', ')}
              </span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function ShippingStep({
  moved,
  form,
  errors,
  onField,
  onContinue,
  account,
  signIn,
  addresses,
  chosen,
  onChoose,
  save,
}) {
  const input = (name, props) => (ids) => (
    <input
      {...ids}
      className="s-field"
      value={form[name]}
      onChange={(event) => onField(name, event.target.value)}
      {...props}
    />
  );
  return (
    <Panel title="Shipping information" moved={moved}>
      <p className="s-muted -mt-3 text-sm [overflow-wrap:anywhere]">
        {account ? (
          `Signed in as ${account.email}. This order will be in your account.`
        ) : (
          <>
            Checking out as a guest.{' '}
            <Link to={signIn} className="s-link">
              Sign in
            </Link>{' '}
            to use saved addresses and keep your order history.
          </>
        )}
      </p>
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          onContinue();
        }}
      >
        <SavedAddresses addresses={addresses} chosen={chosen} onChoose={onChoose} />
        <Field label="Full name" error={errors.name}>
          {input('name', { autoComplete: 'name', required: true, maxLength: 160 })}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Phone"
            error={errors.phone}
            hint="The store or the rider calls this number."
          >
            {input('phone', {
              type: 'tel',
              inputMode: 'tel',
              autoComplete: 'tel',
              required: true,
              maxLength: 24,
            })}
          </Field>
          <Field label="Email" optional error={errors.email}>
            {input('email', { type: 'email', autoComplete: 'email', maxLength: 254 })}
          </Field>
        </div>
        <Field label="Address" error={errors.line} hint="House, road and landmark.">
          {(ids) => (
            <textarea
              {...ids}
              className="s-field min-h-24 py-3"
              autoComplete="street-address"
              required
              maxLength={300}
              value={form.line}
              onChange={(event) => onField('line', event.target.value)}
            />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="City" error={errors.city}>
            {input('city', { autoComplete: 'address-level2', required: true, maxLength: 80 })}
          </Field>
          <Field label="Area" optional error={errors.area}>
            {input('area', { autoComplete: 'address-level3', maxLength: 120 })}
          </Field>
        </div>
        <Field label="Note for the store" optional error={errors.note}>
          {(ids) => (
            <textarea
              {...ids}
              className="s-field min-h-20 py-3"
              maxLength={500}
              value={form.note}
              onChange={(event) => onField('note', event.target.value)}
            />
          )}
        </Field>
        {save.offered && (
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input
              type="checkbox"
              className="size-4"
              checked={save.on}
              onChange={(event) => save.set(event.target.checked)}
            />
            Save this address to my account
          </label>
        )}
        <button type="submit" className="s-btn w-full">
          Continue to delivery
        </button>
      </form>
    </Panel>
  );
}

export function DeliveryStep({ moved, options, optionId, currency, onOption, onBack, onContinue }) {
  return (
    <Panel title="Delivery method" moved={moved}>
      <fieldset>
        <legend className="sr-only">Delivery method</legend>
        <div className="grid gap-3">
          {options.map((option) => {
            const Icon = option.kind === 'pickup' ? Store : Truck;
            return (
              <label key={option.id} className="n-pay">
                <input
                  type="radio"
                  name="delivery"
                  value={option.id}
                  checked={optionId === option.id}
                  onChange={() => onOption(option.id)}
                  className="size-4 shrink-0"
                />
                <Icon size={20} className="shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1 break-words">
                  <span className="block">{option.label}</span>
                  {option.eta && (
                    <span className="s-muted block text-sm font-medium">{option.eta}</span>
                  )}
                </span>
                <span className="tabular-nums">
                  {Number(option.fee) === 0 ? 'Free' : formatMoney(option.fee, currency)}
                </span>
              </label>
            );
          })}
        </div>
        {options.length === 0 && (
          <p className="s-muted text-sm">This store has no delivery options right now.</p>
        )}
      </fieldset>
      <Actions onBack={onBack}>
        <button
          type="button"
          className="s-btn flex-1"
          onClick={onContinue}
          disabled={!options.some((o) => o.id === optionId)}
        >
          Continue to payment
        </button>
      </Actions>
    </Panel>
  );
}

export function PaymentStep({ moved, pickup, disabled, onBack, onContinue }) {
  const { store } = useStore();
  return (
    <Panel title="Payment method" moved={moved}>
      <div className="n-pay !cursor-default !items-start text-sm" data-on="">
        <Banknote size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-base">Cash on delivery</p>
          <p className="s-muted font-medium">
            {pickup
              ? 'Pay in cash when you collect your order.'
              : 'Pay in cash when your order arrives.'}
          </p>
          {store.payment?.cod?.note && <p className="mt-1 break-words">{store.payment.cod.note}</p>}
        </div>
        <CircleCheck size={20} className="shrink-0 text-(--s-good)" aria-hidden="true" />
      </div>
      <Actions onBack={onBack}>
        <button type="button" className="s-btn flex-1" onClick={onContinue} disabled={disabled}>
          Review order
        </button>
      </Actions>
    </Panel>
  );
}

export function ReviewStep({
  moved,
  form,
  quote,
  option,
  submitting,
  disabled,
  notice,
  onEdit,
  onBack,
  onPlace,
}) {
  const { store, slug } = useStore();
  const pickup = option?.kind === 'pickup';
  const policyLinks = [
    ['shipping', 'shipping policy'],
    ['returns', 'returns policy'],
  ].filter(([key]) => store.policies[key]);
  const rows = [
    {
      label: pickup ? 'Collected by' : 'Deliver to',
      step: 1,
      edit: 'Edit shipping details',
      value: (
        <>
          {form.name}, {form.phone}
          <br />
          {[form.line, form.area, form.city].filter(Boolean).join(', ')}
        </>
      ),
    },
    {
      label: 'Delivery',
      step: 2,
      edit: 'Edit delivery method',
      value: option ? [option.label, option.eta].filter(Boolean).join(', ') : 'Not chosen',
    },
    { label: 'Payment', value: 'Cash on delivery' },
    ...(form.note
      ? [{ label: 'Note', step: 1, edit: 'Edit note for the store', value: form.note }]
      : []),
  ];
  return (
    <Panel title="Review your order" moved={moved}>
      {quote && <OrderLines lines={quote.lines} currency={quote.currency} />}
      <dl className="grid gap-4 border-t s-rule pt-4 text-[15px]">
        {rows.map((row) => (
          <div key={row.label} className="grid gap-1 sm:grid-cols-[8rem_minmax(0,1fr)_auto]">
            <dt className="s-muted">{row.label}</dt>
            <dd className="[overflow-wrap:anywhere]">{row.value}</dd>
            {row.step && (
              <dd>
                <button
                  type="button"
                  className="s-link min-h-11 min-w-11 font-bold"
                  onClick={() => onEdit(row.step)}
                  aria-label={row.edit}
                >
                  Edit
                </button>
              </dd>
            )}
          </div>
        ))}
      </dl>
      {notice && (
        <p role="alert" className="text-sm text-(--s-danger)">
          {notice}
        </p>
      )}
      <Actions onBack={onBack}>
        <button type="button" className="s-btn flex-1" onClick={onPlace} disabled={disabled}>
          <Lock size={17} aria-hidden="true" />
          {submitting
            ? 'Placing order…'
            : `Place order${quote ? ` · ${formatMoney(quote.total, quote.currency)}` : ''}`}
        </button>
      </Actions>
      {policyLinks.length > 0 && (
        <p className="s-muted text-xs">
          Before ordering, read the store&apos;s{' '}
          {policyLinks.map(([key, label], i) => (
            <span key={key}>
              {i > 0 && ' and '}
              <Link to={`/store/${slug}/pages/${key}`} className="s-link">
                {label}
              </Link>
            </span>
          ))}
          .
        </p>
      )}
    </Panel>
  );
}

/** Shown instead of the steps when the store sells to signed-in customers only. */
export function SignInGate({ signIn, register }) {
  return (
    <Panel title="Sign in to check out">
      <p className="s-muted -mt-3 text-sm">
        This store takes orders from signed-in customers. Your items stay here while you sign in.
      </p>
      <div className="flex flex-wrap gap-3">
        <Link to={signIn} className="s-btn">
          Sign in
        </Link>
        <Link to={register} className="s-btn-quiet">
          Create an account
        </Link>
      </div>
    </Panel>
  );
}
