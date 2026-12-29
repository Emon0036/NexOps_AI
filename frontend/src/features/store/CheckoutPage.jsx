import { useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { ApiError } from '../../lib/apiClient.js';
import { useResource } from '../../shared/lib/useResource.js';
import { describeAuthError } from '../auth/authErrors.js';
import { useAccount } from './account/AccountContext.js';
import { createAddress, isSignedOut, listAddresses } from './account/accountApi.js';
import { signInPath } from './account/returnPath.js';
import { removeManyFromCart, useCart } from './cart.js';
import { buyNowLine, EMPTY_FORM, fromServerFields, shippingErrors } from './checkoutModel.js';
import {
  DeliveryStep,
  PaymentStep,
  ReviewStep,
  ShippingStep,
  SignInGate,
  StepList,
} from './CheckoutSteps.jsx';
import { CheckoutSummary } from './CheckoutSummary.jsx';
import { Crumbs } from './Crumbs.jsx';
import { getReferral } from './referral.js';
import { saveOrder, trackingPath } from './savedOrders.js';
import { useStore, useStoreMeta } from './StoreContext.js';
import { StoreMessage } from './StoreStates.jsx';
import { placeOrder, quoteCart } from './storeApi.js';

const MAX_ADDRESSES = 10;
const sameAddress = (form, address) =>
  form.line.trim() === address.line &&
  form.city.trim() === address.city &&
  form.area.trim() === (address.area ?? '');

/**
 * Checkout in four steps, cash on delivery, for guests and signed-in customers. The summary
 * always shows the server's quote; the order is placed with the total the shopper saw, and the
 * server refuses it (with a new quote) if anything changed. One request key per distinct
 * submission makes retries safe. The step is in the URL, so the browser's Back goes back a step.
 */
export function CheckoutPage() {
  const { store, slug, announce, t } = useStore();
  // Checkout branding from the theme: a short plain-text note (E01B).
  const checkoutNote = t(store.theme?.checkout.note);
  useStoreMeta(`Checkout | ${store.name}`);
  // Older store payloads have no payment block; cash on delivery was always on.
  const codOff = store.payment?.cod?.enabled === false;
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const session = useAccount();
  const account = session.account;

  const cart = useCart(slug);
  const buyNow = buyNowLine(params);
  const items = buyNow ? [buyNow] : cart.map((line) => ({ slug: line.slug, quantity: line.qty }));

  const [optionId, setOptionId] = useState(store.delivery.options[0]?.id ?? null);
  const [code, setCode] = useState(null);
  const [edits, setEdits] = useState({});
  const [chosen, setChosen] = useState(null);
  const [saveAddress, setSaveAddress] = useState(false);
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [moves, setMoves] = useState(0);
  // The furthest step whose earlier steps were completed; a typed-in ?step= cannot skip ahead.
  const [reached, setReached] = useState(1);
  const attempt = useRef({ payload: null, key: null });

  const step = Math.min(reached, Math.max(1, Math.trunc(Number(params.get('step'))) || 1));
  // The signed-in customer's own details fill the form until they type something else.
  const form = {
    ...EMPTY_FORM,
    name: account?.name ?? '',
    phone: account?.phone ?? '',
    email: account?.email ?? '',
    ...edits,
  };

  const saved = useResource(account ? `account-addresses:${slug}:${account.id}` : null, (signal) =>
    listAddresses(slug, signal),
  );
  const addresses = (account && saved.data?.addresses) || [];

  const quoteKey = items.length
    ? `quote:${slug}:${JSON.stringify([items, optionId, code, account?.id ?? null])}`
    : null;
  const quote = useResource(quoteKey, (signal) =>
    quoteCart(
      slug,
      {
        items,
        ...(optionId ? { deliveryOptionId: optionId } : {}),
        ...(code ? { code } : {}),
      },
      signal,
    ),
  );

  if (!items.length)
    return (
      <StoreMessage
        title="Your cart is empty"
        action={
          <Link to={`/store/${slug}/products`} className="s-btn">
            Browse products
          </Link>
        }
      >
        <p>Add products to your cart, then check out here.</p>
      </StoreMessage>
    );

  const q = quote.data?.quote;
  const options = q?.deliveryOptions ?? store.delivery.options;
  const option = options.find((o) => o.id === optionId) ?? null;
  const blocked = q?.lines.some((line) => line.status !== 'ok') ?? false;
  const signInNeeded = !account && (q?.signInRequired ?? store.checkout?.guest === false);
  const here = `${location.pathname}${location.search}`;
  const signIn = signInPath(slug, here);

  function goTo(next) {
    setMoves((n) => n + 1);
    setParams((prev) => {
      const query = new URLSearchParams(prev);
      if (next === 1) query.delete('step');
      else query.set('step', String(next));
      return query;
    });
  }
  function advance(next) {
    setNotice('');
    setReached((r) => Math.max(r, next));
    goTo(next);
  }

  function setField(name, value) {
    setEdits((e) => ({ ...e, [name]: value }));
    setErrors((e) => ({ ...e, [name]: undefined }));
  }

  function chooseAddress(address) {
    setChosen(address.id);
    setErrors({});
    // A copy for this order: editing it below changes neither the saved address nor any order.
    setEdits((e) => ({
      ...e,
      name: address.recipientName,
      phone: address.phone,
      line: address.line,
      city: address.city,
      area: address.area ?? '',
    }));
  }

  function finishShipping() {
    const found = shippingErrors(form);
    setErrors(found);
    if (Object.keys(found).length) {
      setNotice('');
      return;
    }
    advance(2);
  }

  const canSaveAddress =
    Boolean(account) &&
    saved.status === 'ready' &&
    addresses.length < MAX_ADDRESSES &&
    form.line.trim() !== '' &&
    !addresses.some((a) => sameAddress(form, a));

  async function place() {
    if (!q || submitting) return;
    const body = {
      items,
      deliveryOptionId: optionId,
      contact: { name: form.name, phone: form.phone, email: form.email.trim() || null },
      address: { line: form.line, city: form.city, area: form.area || null },
      note: form.note || null,
      ...(q.coupon?.applied ? { code: q.coupon.code } : {}),
      expectedTotal: q.total,
    };
    // Same submission (e.g. after a timeout) reuses its key; any change gets a new one.
    const payload = JSON.stringify([account?.id ?? null, body]);
    if (attempt.current.payload !== payload) {
      attempt.current = { payload, key: crypto.randomUUID() };
    }
    const ref = getReferral(slug);
    setSubmitting(true);
    setNotice('');
    setErrors({});
    try {
      const { order, tracking } = await placeOrder(slug, {
        requestKey: attempt.current.key,
        ...body,
        ...(ref ? { ref } : {}),
      });
      saveOrder(slug, {
        orderNumber: order.orderNumber,
        token: tracking.token,
        expiresAt: tracking.expiresAt,
        placedAt: order.placedAt,
        total: order.total,
        currency: order.currency,
      });
      if (!buyNow)
        removeManyFromCart(
          slug,
          items.map((i) => i.slug),
        );
      if (canSaveAddress && saveAddress) {
        // The order is placed either way; a full address book must not look like a failed order.
        createAddress(slug, {
          recipientName: form.name,
          phone: form.phone,
          line: form.line,
          city: form.city,
          area: form.area || null,
        }).catch(() => announce('The address was not saved to your account.'));
      }
      announce(`Order ${order.orderNumber} placed.`);
      navigate(trackingPath(slug, tracking.token), { replace: true, state: { placed: true } });
    } catch (error) {
      setSubmitting(false);
      const fresh = error instanceof ApiError ? error.details?.quote : null;
      if (fresh) {
        quote.setData({ quote: fresh });
        if (fresh.deliveryOptionId !== optionId) {
          setOptionId(fresh.deliveryOptionId);
          goTo(2);
        }
      }
      if (isSignedOut(error) || error?.code === 'SIGN_IN_REQUIRED') {
        // Never placed as a guest order without the shopper knowing.
        session.signedOut();
        setNotice('You were signed out, so the order was not placed. Sign in again to continue.');
        return;
      }
      const { message, fields } = describeAuthError(error);
      const shipping = fromServerFields(fields);
      if (Object.keys(shipping).length) {
        setErrors(shipping);
        goTo(1);
      }
      setNotice(
        error instanceof ApiError && error.status === 0
          ? "Couldn't reach the store. Check your connection and place the order again; it will not be placed twice."
          : message,
      );
    }
  }

  return (
    <div className="s-wrap pb-16">
      <Crumbs
        items={[
          { label: 'Home', to: `/store/${slug}` },
          buyNow
            ? { label: 'Product', to: `/store/${slug}/products/${buyNow.slug}` }
            : { label: 'Cart', to: `/store/${slug}/cart` },
          { label: 'Checkout' },
        ]}
      />
      <h1 className="s-head n-h1">Checkout</h1>
      {checkoutNote && (
        <p className="s-muted mt-3 max-w-[60ch] whitespace-pre-line">{checkoutNote}</p>
      )}
      {codOff && (
        <p
          role="alert"
          className="mt-5 rounded-[14px_14px_14px_5px] border-[1.5px] border-dashed border-(--n-field-line) bg-(--n-chip) p-4 text-sm font-semibold text-(--n-accent-deep)"
        >
          This store is not taking orders right now.
          {store.contact?.phone ? ` Call ${store.contact.phone} to order.` : ''}
        </p>
      )}
      {!signInNeeded && <StepList step={step} onStep={goTo} />}
      <div className="grid gap-[30px] min-[901px]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 content-start gap-4">
          {notice && (step !== 4 || signInNeeded) && (
            <p role="alert" className="text-sm text-(--s-danger)">
              {notice}
            </p>
          )}
          {signInNeeded ? (
            session.status === 'loading' ? (
              <div className="s-skel h-40" aria-busy="true" />
            ) : (
              <SignInGate
                signIn={signIn}
                register={signIn.replace('/account/sign-in', '/account/register')}
              />
            )
          ) : step === 1 ? (
            <ShippingStep
              moved={moves}
              form={form}
              errors={errors}
              onField={setField}
              onContinue={finishShipping}
              account={account}
              signIn={signIn}
              addresses={addresses}
              chosen={chosen}
              onChoose={chooseAddress}
              save={{ offered: canSaveAddress, on: saveAddress, set: setSaveAddress }}
            />
          ) : step === 2 ? (
            <DeliveryStep
              moved={moves}
              options={options}
              optionId={optionId}
              currency={store.currency}
              onOption={setOptionId}
              onBack={() => goTo(1)}
              onContinue={() => advance(3)}
            />
          ) : step === 3 ? (
            <PaymentStep
              moved={moves}
              pickup={option?.kind === 'pickup'}
              disabled={codOff}
              onBack={() => goTo(2)}
              onContinue={() => advance(4)}
            />
          ) : (
            <ReviewStep
              moved={moves}
              form={form}
              quote={q}
              option={option}
              submitting={submitting}
              disabled={codOff || blocked || !q?.ready || submitting}
              notice={notice}
              onEdit={goTo}
              onBack={() => goTo(3)}
              onPlace={place}
            />
          )}
        </div>
        <CheckoutSummary
          quote={quote}
          code={code}
          onCode={setCode}
          fixLink={
            buyNow
              ? { to: `/store/${slug}/products/${buyNow.slug}`, label: 'Go back to the product' }
              : { to: `/store/${slug}/cart`, label: 'Update your cart' }
          }
        />
      </div>
    </div>
  );
}
