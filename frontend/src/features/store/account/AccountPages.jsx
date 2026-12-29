import {
  Heart,
  LayoutDashboard,
  LogOut,
  MapPin,
  Package,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import { useResource } from '../../../shared/lib/useResource.js';
import { describeAuthError } from '../../auth/authErrors.js';
import { Crumbs } from '../Crumbs.jsx';
import { useStore, useStoreMeta } from '../StoreContext.js';
import { useWishlist } from '../wishlist.js';
import { useAccount, signalAccountChange } from './AccountContext.js';
import { FormNotice, Field, PASSWORD_HINT, PasswordInput } from './AccountFields.jsx';
import { OrderRow } from './AccountOrders.jsx';
import { DeleteAccount } from './DeleteAccount.jsx';
import {
  changePassword,
  createAddress,
  deleteAddress,
  listAccountOrders,
  listAddresses,
  logout,
  requestEmailChange,
  resendVerification,
  setDefaultAddress,
  updateAddress,
  updateNotifications,
  updateProfile,
} from './accountApi.js';
import { signInPath } from './returnPath.js';
import { useAccountAction } from './useAccountAction.js';

const SECTIONS = [
  { to: '', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: 'orders', label: 'Orders', icon: Package },
  { to: 'profile', label: 'Profile', icon: UserRound },
  { to: 'addresses', label: 'Addresses', icon: MapPin },
  { to: 'security', label: 'Sign-in and security', icon: ShieldCheck },
];

/** /store/:slug/account: signed-in shoppers only, with the account navigation. */
export function AccountLayout() {
  const { store, slug, announce } = useStore();
  const account = useAccount();
  const location = useLocation();
  const navigate = useNavigate();
  const [leaving, setLeaving] = useState(false);
  useStoreMeta(`Your account | ${store.name}`);

  if (account.status === 'loading')
    return (
      <div className="s-wrap grid gap-4 py-12" aria-busy="true">
        <div className="s-skel h-10 w-64" />
        <div className="s-skel h-40 w-full max-w-2xl" />
        <span className="sr-only" role="status">
          Loading your account
        </span>
      </div>
    );
  if (account.status !== 'signedIn')
    return <Navigate to={signInPath(slug, `${location.pathname}${location.search}`)} replace />;

  async function signOut() {
    setLeaving(true);
    try {
      await logout(slug);
    } catch {
      // The cookie is cleared server-side when possible; locally we sign out regardless.
    }
    account.signedOut();
    signalAccountChange(slug);
    announce('Signed out.');
    navigate(`/store/${slug}`, { replace: true });
  }

  const base = `/store/${slug}/account`;
  return (
    <div className="s-wrap pb-10">
      <Crumbs items={[{ label: 'Home', to: `/store/${slug}` }, { label: 'Your account' }]} />
      <h1 className="s-head n-h1 [overflow-wrap:anywhere]">Hello, {account.account.name}</h1>
      <p className="s-muted mt-1 [overflow-wrap:anywhere]">Signed in as {account.account.email}</p>
      <div className="n-with-side">
        <div className="n-panel n-side">
          <nav aria-label="Account" className="n-menu">
            {SECTIONS.map(({ to, label, icon: Icon, end }) => (
              <NavLink key={label} to={to ? `${base}/${to}` : base} end={end}>
                <Icon size={19} aria-hidden="true" />
                {label}
              </NavLink>
            ))}
            <Link to={`/store/${slug}/wishlist`}>
              <Heart size={19} aria-hidden="true" />
              Wishlist
            </Link>
            <button type="button" className="n-out" onClick={signOut} disabled={leaving}>
              <LogOut size={19} aria-hidden="true" />
              {leaving ? 'Signing out…' : 'Sign out'}
            </button>
          </nav>
        </div>
        <div className="min-w-0">
          <Outlet />
        </div>
      </div>
    </div>
  );
}

function Panel({ title, description, children, action }) {
  return (
    <section className="n-panel">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="s-head n-h3">{title}</h2>
          {description && (
            <p className="s-muted mt-1 text-sm [overflow-wrap:anywhere]">{description}</p>
          )}
        </div>
        {action}
      </div>
      <div className="mt-5">{children}</div>
    </section>
  );
}

function VerifyBanner() {
  const { slug } = useStore();
  const account = useAccount();
  const run = useAccountAction();
  const [state, setState] = useState({ busy: false, message: '', tone: 'status' });
  if (account.account.emailVerified) return null;

  async function resend() {
    setState({ busy: true, message: '', tone: 'status' });
    try {
      const result = await run(() => resendVerification(slug));
      setState({
        busy: false,
        tone: 'status',
        message: result.sent ? `We sent a new link to ${account.account.email}.` : '',
      });
      if (!result.sent) account.refresh();
    } catch (error) {
      setState({ busy: false, tone: 'error', message: describeAuthError(error).message });
    }
  }

  return (
    <div className="n-info text-sm [overflow-wrap:anywhere]">
      <p className="font-bold">Confirm your email</p>
      <p className="s-muted mt-1">
        Open the link we sent to {account.account.email}. It confirms the address is yours.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" className="s-btn-quiet" onClick={resend} disabled={state.busy}>
          {state.busy ? 'Sending…' : 'Send a new link'}
        </button>
        <FormNotice tone={state.tone}>{state.message}</FormNotice>
      </div>
    </div>
  );
}

export function AccountOverview() {
  const { slug } = useStore();
  const account = useAccount();
  const run = useAccountAction();
  const addresses = useResource(`account-addresses:${slug}:${account.account.id}`, (signal) =>
    run(() => listAddresses(slug, signal)),
  );
  const recent = useResource(`account-recent:${slug}:${account.account.id}`, (signal) =>
    run(() => listAccountOrders(slug, { page: 1, pageSize: 3 }, signal)),
  );
  const wished = useWishlist(slug).length;
  const fallback = addresses.data?.addresses.find((a) => a.isDefault);
  const me = account.account;
  const orders = recent.data?.items ?? [];
  return (
    <div className="grid gap-6">
      <VerifyBanner />
      <dl className="n-kpis" aria-label="At a glance">
        {[
          ['Orders', recent.data?.total],
          ['Saved items', wished],
          ['Addresses', addresses.data?.addresses.length],
        ].map(([label, value]) => (
          <div key={label} className="n-panel flex flex-col-reverse">
            <dt className="s-muted text-sm font-semibold">{label}</dt>
            <dd>
              <b>{value ?? '…'}</b>
            </dd>
          </div>
        ))}
      </dl>
      {orders.length > 0 && (
        <Panel
          title="Recent orders"
          action={
            <Link to={`/store/${slug}/account/orders`} className="s-link text-sm font-bold">
              See all orders
            </Link>
          }
        >
          <ul>
            {orders.map((order) => (
              <OrderRow key={order.orderNumber} order={order} />
            ))}
          </ul>
        </Panel>
      )}
      <div className="grid gap-6 md:grid-cols-2">
        <Panel
          title="Profile"
          action={
            <Link to={`/store/${slug}/account/profile`} className="s-link text-sm">
              Edit
            </Link>
          }
        >
          <dl className="grid gap-3 text-sm">
            <div>
              <dt className="s-muted">Name</dt>
              <dd>{me.name}</dd>
            </div>
            <div>
              <dt className="s-muted">Email</dt>
              <dd className="break-all">{me.email}</dd>
            </div>
            <div>
              <dt className="s-muted">Phone</dt>
              <dd>{me.phone ?? 'Not added'}</dd>
            </div>
          </dl>
        </Panel>
        <Panel
          title="Default address"
          action={
            <Link to={`/store/${slug}/account/addresses`} className="s-link text-sm">
              Manage
            </Link>
          }
        >
          {addresses.status === 'loading' ? (
            <div className="s-skel h-16" aria-busy="true" />
          ) : fallback ? (
            <AddressText address={fallback} />
          ) : (
            <p className="s-muted text-sm">
              No saved address yet.{' '}
              <Link to={`/store/${slug}/account/addresses`} className="s-link">
                Add one
              </Link>{' '}
              to fill in checkout faster.
            </p>
          )}
        </Panel>
      </div>
      <p className="s-muted text-sm">
        Orders you place while signed in are under{' '}
        <Link to={`/store/${slug}/account/orders`} className="s-link">
          Orders
        </Link>
        . Orders placed as a guest stay on their tracking links.
      </p>
    </div>
  );
}

function EmailChoices() {
  const { slug, announce } = useStore();
  const account = useAccount();
  const run = useAccountAction();
  const saved = account.account.notifications;
  const [saving, setSaving] = useState(null); // the choice on its way to the server
  const [notice, setNotice] = useState('');

  async function change(next) {
    setSaving({ ...saved, ...next });
    setNotice('');
    try {
      const res = await run(() => updateNotifications(slug, { ...saved, ...next }));
      account.setAccount(res.account);
      announce('Email choices saved.');
    } catch (error) {
      setNotice(describeAuthError(error).message);
    } finally {
      setSaving(null);
    }
  }

  return (
    <Panel
      title="Order emails"
      description={
        account.account.emailVerified
          ? 'Emails about signing in and your password are always sent.'
          : 'Order emails start after you confirm your email address.'
      }
    >
      <div className="grid gap-1">
        {[
          ['orderUpdates', 'Order placed, confirmed, sent, delivered or refunded'],
          ['requestUpdates', 'Answers to my cancellation and return requests'],
        ].map(([key, label]) => (
          <label key={key} className="flex min-h-11 items-center gap-3 text-sm">
            <input
              type="checkbox"
              className="size-4 shrink-0"
              checked={(saving ?? saved)[key]}
              disabled={saving !== null}
              onChange={(event) => change({ [key]: event.target.checked })}
            />
            {label}
          </label>
        ))}
      </div>
      <FormNotice>{notice}</FormNotice>
    </Panel>
  );
}

export function AccountProfile() {
  return (
    <div className="grid gap-6">
      <ProfilePanel />
      <EmailChoices />
    </div>
  );
}

function ProfilePanel() {
  const { slug, announce } = useStore();
  const account = useAccount();
  const run = useAccountAction();
  const [form, setForm] = useState({
    name: account.account.name,
    phone: account.account.phone ?? '',
  });
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState({ tone: 'error', text: '' });
  const [busy, setBusy] = useState(false);
  const set = (field) => (event) => setForm((f) => ({ ...f, [field]: event.target.value }));

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setErrors({});
    setNotice({ tone: 'error', text: '' });
    try {
      const { account: saved } = await run(() =>
        updateProfile(slug, { name: form.name, phone: form.phone || null }),
      );
      account.setAccount(saved);
      setForm({ name: saved.name, phone: saved.phone ?? '' });
      setNotice({ tone: 'status', text: 'Profile saved.' });
      announce('Profile saved.');
    } catch (error) {
      const { message, fields } = describeAuthError(error);
      setErrors(fields);
      setNotice({ tone: 'error', text: message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Profile" description="Your name and phone number fill in checkout for you.">
      <form onSubmit={submit} noValidate className="grid max-w-lg gap-5">
        <Field label="Full name" error={errors.name}>
          {(ids) => (
            <input
              {...ids}
              className="s-field"
              autoComplete="name"
              required
              maxLength={160}
              value={form.name}
              onChange={set('name')}
            />
          )}
        </Field>
        <Field label="Phone" optional error={errors.phone}>
          {(ids) => (
            <input
              {...ids}
              className="s-field"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={24}
              value={form.phone}
              onChange={set('phone')}
            />
          )}
        </Field>
        <FormNotice tone={notice.tone}>{notice.text}</FormNotice>
        <div>
          <button type="submit" className="s-btn" disabled={busy}>
            {busy ? 'Saving…' : 'Save profile'}
          </button>
        </div>
      </form>
    </Panel>
  );
}

function AddressText({ address }) {
  return (
    <address className="text-sm not-italic leading-relaxed">
      <span className="font-bold">{address.recipientName}</span>
      <br />
      {address.line}
      <br />
      {[address.area, address.city].filter(Boolean).join(', ')}
      <br />
      <span className="s-muted">{address.phone}</span>
    </address>
  );
}

const EMPTY_ADDRESS = { label: '', recipientName: '', phone: '', line: '', area: '', city: '' };

function AddressForm({ initial, submitLabel, onSubmit, onCancel, showDefault }) {
  const [form, setForm] = useState({ ...EMPTY_ADDRESS, ...initial, isDefault: false });
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (field) => (event) => setForm((f) => ({ ...f, [field]: event.target.value }));

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setErrors({});
    setNotice('');
    try {
      await onSubmit({
        label: form.label || null,
        recipientName: form.recipientName,
        phone: form.phone,
        line: form.line,
        area: form.area || null,
        city: form.city,
        ...(showDefault && form.isDefault ? { isDefault: true } : {}),
      });
    } catch (error) {
      const { message, fields } = describeAuthError(error);
      setErrors(fields);
      setNotice(message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Recipient" error={errors.recipientName}>
          {(ids) => (
            <input
              {...ids}
              className="s-field"
              autoComplete="name"
              required
              maxLength={160}
              value={form.recipientName}
              onChange={set('recipientName')}
            />
          )}
        </Field>
        <Field label="Phone" error={errors.phone} hint="The rider calls this number.">
          {(ids) => (
            <input
              {...ids}
              className="s-field"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              required
              maxLength={24}
              value={form.phone}
              onChange={set('phone')}
            />
          )}
        </Field>
      </div>
      <Field label="Address" error={errors.line} hint="House, road and landmark.">
        {(ids) => (
          <textarea
            {...ids}
            className="s-field min-h-20 py-3"
            autoComplete="street-address"
            required
            maxLength={300}
            value={form.line}
            onChange={set('line')}
          />
        )}
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="City" error={errors.city}>
          {(ids) => (
            <input
              {...ids}
              className="s-field"
              autoComplete="address-level2"
              required
              maxLength={80}
              value={form.city}
              onChange={set('city')}
            />
          )}
        </Field>
        <Field label="Area" optional error={errors.area}>
          {(ids) => (
            <input
              {...ids}
              className="s-field"
              autoComplete="address-level3"
              maxLength={120}
              value={form.area}
              onChange={set('area')}
            />
          )}
        </Field>
        <Field label="Label" optional error={errors.label} hint="For example Home or Office.">
          {(ids) => (
            <input
              {...ids}
              className="s-field"
              maxLength={40}
              value={form.label}
              onChange={set('label')}
            />
          )}
        </Field>
      </div>
      {showDefault && (
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input
            type="checkbox"
            className="size-4"
            checked={form.isDefault}
            onChange={(event) => setForm((f) => ({ ...f, isDefault: event.target.checked }))}
          />
          Use as my default address
        </label>
      )}
      <FormNotice>{notice}</FormNotice>
      <div className="flex flex-wrap gap-3">
        <button type="submit" className="s-btn" disabled={busy}>
          {busy ? 'Saving…' : submitLabel}
        </button>
        <button type="button" className="s-btn-quiet" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function AccountAddresses() {
  const { slug, announce } = useStore();
  const { account } = useAccount();
  const run = useAccountAction();
  const list = useResource(`account-addresses:${slug}:${account.id}`, (signal) =>
    run(() => listAddresses(slug, signal)),
  );
  const [editing, setEditing] = useState(null); // null | 'new' | address id
  const [confirming, setConfirming] = useState(null);
  const [notice, setNotice] = useState('');
  const addresses = list.data?.addresses ?? [];

  const replaceAll = (next) => list.setData({ addresses: next });

  async function act(work, message) {
    setNotice('');
    try {
      await work();
      announce(message);
    } catch (error) {
      setNotice(describeAuthError(error).message);
    }
  }

  return (
    <Panel
      title="Addresses"
      description="Saved addresses are ready to choose at checkout. You can keep up to 10."
      action={
        editing === null && addresses.length < 10 ? (
          <button type="button" className="s-btn-quiet" onClick={() => setEditing('new')}>
            Add address
          </button>
        ) : null
      }
    >
      <div className="grid gap-4">
        <FormNotice>{notice}</FormNotice>
        {editing === 'new' && (
          <div className="n-inset">
            <h3 className="mb-4 font-medium">New address</h3>
            <AddressForm
              initial={{}}
              submitLabel="Save address"
              showDefault={addresses.length > 0}
              onCancel={() => setEditing(null)}
              onSubmit={async (body) => {
                await run(() => createAddress(slug, body));
                const fresh = await run(() => listAddresses(slug));
                replaceAll(fresh.addresses);
                setEditing(null);
                announce('Address saved.');
              }}
            />
          </div>
        )}
        {list.status === 'loading' && <div className="s-skel h-24" aria-busy="true" />}
        {list.status === 'error' && !list.data && (
          <p className="s-muted text-sm">
            Your addresses didn&apos;t load.{' '}
            <button type="button" className="s-link" onClick={list.reload}>
              Try again
            </button>
          </p>
        )}
        {list.status !== 'loading' && addresses.length === 0 && editing !== 'new' && (
          <p className="s-muted text-sm">
            No saved addresses yet. Add one and it will be ready at checkout.
          </p>
        )}
        <ul className="grid gap-4" aria-label="Saved addresses">
          {addresses.map((address) => (
            <li key={address.id} className="n-inset" data-testid="address-card">
              {editing === address.id ? (
                <AddressForm
                  initial={{ ...address, label: address.label ?? '', area: address.area ?? '' }}
                  submitLabel="Save changes"
                  showDefault={false}
                  onCancel={() => setEditing(null)}
                  onSubmit={async (body) => {
                    const { address: saved } = await run(() =>
                      updateAddress(slug, address.id, body),
                    );
                    replaceAll(addresses.map((a) => (a.id === saved.id ? saved : a)));
                    setEditing(null);
                    announce('Address updated.');
                  }}
                />
              ) : (
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="mb-1 flex flex-wrap items-center gap-2 text-sm font-semibold">
                      {address.label ?? 'Address'}
                      {address.isDefault && <span className="s-badge">Default</span>}
                    </p>
                    <AddressText address={address} />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {!address.isDefault && (
                      <button
                        type="button"
                        className="s-btn-quiet"
                        onClick={() =>
                          act(async () => {
                            const res = await run(() => setDefaultAddress(slug, address.id));
                            replaceAll(res.addresses);
                          }, 'Default address changed.')
                        }
                      >
                        Make default
                      </button>
                    )}
                    <button
                      type="button"
                      className="s-btn-quiet"
                      onClick={() => setEditing(address.id)}
                      aria-label={`Edit ${address.label ?? 'address'}`}
                    >
                      Edit
                    </button>
                    {confirming === address.id ? (
                      <>
                        <button
                          type="button"
                          className="n-remove"
                          onClick={() =>
                            act(async () => {
                              const res = await run(() => deleteAddress(slug, address.id));
                              replaceAll(res.addresses);
                              setConfirming(null);
                            }, 'Address deleted.')
                          }
                        >
                          Confirm delete
                        </button>
                        <button
                          type="button"
                          className="s-btn-quiet"
                          onClick={() => setConfirming(null)}
                        >
                          Keep
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="s-btn-quiet"
                        onClick={() => setConfirming(address.id)}
                        aria-label={`Delete ${address.label ?? 'address'}`}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}

function PasswordPanel() {
  const { slug, announce } = useStore();
  const run = useAccountAction();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '' });
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState({ tone: 'error', text: '' });
  const [busy, setBusy] = useState(false);
  const set = (field) => (event) => setForm((f) => ({ ...f, [field]: event.target.value }));

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setErrors({});
    setNotice({ tone: 'error', text: '' });
    try {
      await run(() => changePassword(slug, form));
      setForm({ currentPassword: '', newPassword: '' });
      setNotice({
        tone: 'status',
        text: 'Password changed. Other devices were signed out; this one stays signed in.',
      });
      announce('Password changed.');
    } catch (error) {
      const { message, fields } = describeAuthError(error);
      setErrors(fields);
      setNotice({ tone: 'error', text: message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Password" description="Changing it signs you out on every other device.">
      <form onSubmit={submit} noValidate className="grid max-w-lg gap-5">
        <Field label="Current password" error={errors.currentPassword}>
          {(ids) => (
            <PasswordInput
              {...ids}
              autoComplete="current-password"
              value={form.currentPassword}
              onChange={set('currentPassword')}
            />
          )}
        </Field>
        <Field label="New password" error={errors.newPassword} hint={PASSWORD_HINT}>
          {(ids) => (
            <PasswordInput
              {...ids}
              autoComplete="new-password"
              value={form.newPassword}
              onChange={set('newPassword')}
            />
          )}
        </Field>
        <FormNotice tone={notice.tone}>{notice.text}</FormNotice>
        <div>
          <button type="submit" className="s-btn" disabled={busy}>
            {busy ? 'Saving…' : 'Change password'}
          </button>
        </div>
      </form>
    </Panel>
  );
}

function EmailPanel() {
  const { slug } = useStore();
  const account = useAccount();
  const run = useAccountAction();
  const [form, setForm] = useState({ email: '', currentPassword: '' });
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState({ tone: 'error', text: '' });
  const [busy, setBusy] = useState(false);
  const set = (field) => (event) => setForm((f) => ({ ...f, [field]: event.target.value }));

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setErrors({});
    setNotice({ tone: 'error', text: '' });
    try {
      const { message } = await run(() => requestEmailChange(slug, form));
      setNotice({ tone: 'status', text: `${message} Until then, keep using your current email.` });
      setForm({ email: '', currentPassword: '' });
    } catch (error) {
      const { message, fields } = describeAuthError(error);
      setErrors(fields);
      setNotice({ tone: 'error', text: message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel
      title="Email"
      description={`You sign in with ${account.account.email}. A new address is used only after you confirm it.`}
    >
      <form onSubmit={submit} noValidate className="grid max-w-lg gap-5">
        <Field label="New email" error={errors.email}>
          {(ids) => (
            <input
              {...ids}
              className="s-field"
              type="email"
              autoComplete="email"
              required
              maxLength={254}
              value={form.email}
              onChange={set('email')}
            />
          )}
        </Field>
        <Field label="Current password" error={errors.currentPassword}>
          {(ids) => (
            <PasswordInput
              {...ids}
              autoComplete="current-password"
              value={form.currentPassword}
              onChange={set('currentPassword')}
            />
          )}
        </Field>
        <FormNotice tone={notice.tone}>{notice.text}</FormNotice>
        <div>
          <button type="submit" className="s-btn" disabled={busy}>
            {busy ? 'Sending…' : 'Send confirmation link'}
          </button>
        </div>
      </form>
    </Panel>
  );
}

export function AccountSecurity() {
  return (
    <div className="grid gap-6">
      <PasswordPanel />
      <EmailPanel />
      <DeleteAccount />
    </div>
  );
}
