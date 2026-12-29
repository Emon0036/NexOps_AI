import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router';
import { describeAuthError } from '../../auth/authErrors.js';
import { useStore, useStoreMeta } from '../StoreContext.js';
import { StoreLogo } from '../StoreLogo.jsx';
import { getCart, replaceCart } from '../cart.js';
import { getWishlist, replaceWishlist } from '../wishlist.js';
import { useAccount, signalAccountChange } from './AccountContext.js';
import { FormNotice, Field, PASSWORD_HINT, PasswordInput } from './AccountFields.jsx';
import {
  forgotPassword,
  login,
  mergeShopping,
  register,
  resetPassword,
  verifyEmail,
} from './accountApi.js';
import { safeReturnPath } from './returnPath.js';

/** Joins this device's cart to the account's. Signing in stands even if that fails. */
async function mergeGuestShopping(slug) {
  try {
    const state = await mergeShopping(slug, {
      cart: getCart(slug).map((line) => ({ slug: line.slug, qty: line.qty })),
      wishlist: getWishlist(slug),
    });
    replaceCart(slug, state.cart);
    replaceWishlist(slug, state.wishlist);
  } catch {
    // The cart on this device stays as it was.
  }
}

/** The centred card every sign-in page uses; `tab` marks the page among the three main ones. */
function AuthShell({ title, intro, children, footer, tab, query = '' }) {
  const { slug } = useStore();
  return (
    <div className="s-wrap flex justify-center py-10 md:py-14">
      <div className="n-panel w-full max-w-[480px] md:!p-[34px]">
        <div className="n-logo mx-auto mb-5 w-fit max-w-full" aria-hidden="true">
          <StoreLogo />
        </div>
        <h1 className="s-head text-center n-h2">{title}</h1>
        {intro && <p className="s-muted mt-2 text-center">{intro}</p>}
        {tab && (
          <nav aria-label="Account access" className="n-tabs mt-6 justify-center">
            {[
              ['sign-in', 'Sign in'],
              ['register', 'Create an account'],
              ['forgot-password', 'Reset password'],
            ].map(([path, label]) =>
              path === tab ? (
                <span key={path} className="n-tab" aria-current="page">
                  {label}
                </span>
              ) : (
                <Link
                  key={path}
                  to={`/store/${slug}/account/${path}${path === 'forgot-password' ? '' : query}`}
                  className="n-tab"
                >
                  {label}
                </Link>
              ),
            )}
          </nav>
        )}
        <div className="mt-6">{children}</div>
        {footer && <div className="mt-7 border-t s-rule pt-5 text-center text-sm">{footer}</div>}
      </div>
    </div>
  );
}

/** Reads `#token=` from an emailed link once, then removes it from the address bar and history. */
function useLinkToken() {
  const { hash, pathname } = useLocation();
  const [token] = useState(() => new URLSearchParams(hash.slice(1)).get('token') ?? '');
  useEffect(() => {
    if (!hash) return;
    const opened = new URLSearchParams(hash.slice(1)).get('token');
    // Another link opened in this tab changes only the fragment, so the page starts over for it.
    if (opened && opened !== token) window.location.reload();
    else window.history.replaceState(window.history.state, '', pathname);
  }, [hash, pathname, token]);
  return token;
}

function useAuthForm(initial) {
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (field) => (event) => setForm((f) => ({ ...f, [field]: event.target.value }));
  const fail = (error) => {
    const { message, fields } = describeAuthError(error);
    setErrors(fields);
    setNotice(message);
    setBusy(false);
  };
  return { form, set, errors, setErrors, notice, setNotice, busy, setBusy, fail };
}

export function SignInForm({ onSignedIn, mergeCart = true, children }) {
  const { slug, announce } = useStore();
  const account = useAccount();
  const f = useAuthForm({ email: '', password: '' });

  async function submit(event) {
    event.preventDefault();
    if (f.busy) return;
    f.setBusy(true);
    f.setNotice('');
    f.setErrors({});
    try {
      const { account: signedIn } = await login(slug, f.form);
      if (mergeCart) await mergeGuestShopping(slug);
      account.setAccount(signedIn);
      signalAccountChange(slug);
      announce(`Signed in as ${signedIn.name}.`);
      onSignedIn();
    } catch (error) {
      f.fail(error);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-5">
      <Field label="Email" error={f.errors.email}>
        {(ids) => (
          <input
            {...ids}
            className="s-field"
            type="email"
            autoComplete="email"
            required
            maxLength={254}
            value={f.form.email}
            onChange={f.set('email')}
          />
        )}
      </Field>
      <Field label="Password" error={f.errors.password}>
        {(ids) => (
          <PasswordInput
            {...ids}
            autoComplete="current-password"
            value={f.form.password}
            onChange={f.set('password')}
          />
        )}
      </Field>
      {children}
      <FormNotice>{f.notice}</FormNotice>
      <button type="submit" className="s-btn w-full" disabled={f.busy}>
        {f.busy ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
}

export function SignInPage() {
  const { store, slug } = useStore();
  useStoreMeta(`Sign in | ${store.name}`);
  const account = useAccount();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeReturnPath(slug, params.get('next'));

  if (account.status === 'signedIn') return <Navigate to={next} replace />;

  const query = params.get('next') ? `?next=${encodeURIComponent(next)}` : '';
  return (
    <AuthShell
      title="Sign in"
      intro={`Your ${store.name} account keeps your details and addresses ready for checkout.`}
      tab="sign-in"
      query={query}
    >
      <SignInForm onSignedIn={() => navigate(next, { replace: true })}>
        <div className="-mt-2 text-sm">
          <Link to={`/store/${slug}/account/forgot-password`} className="s-link">
            Forgot your password?
          </Link>
        </div>
      </SignInForm>
    </AuthShell>
  );
}

export function RegisterPage() {
  const { store, slug, announce } = useStore();
  useStoreMeta(`Create an account | ${store.name}`);
  const account = useAccount();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeReturnPath(slug, params.get('next'));
  const f = useAuthForm({ name: '', email: '', password: '' });

  if (account.status === 'signedIn') return <Navigate to={next} replace />;

  async function submit(event) {
    event.preventDefault();
    if (f.busy) return;
    f.setBusy(true);
    f.setNotice('');
    f.setErrors({});
    try {
      const { account: created } = await register(slug, f.form);
      await mergeGuestShopping(slug);
      account.setAccount(created);
      signalAccountChange(slug);
      announce('Account created. Check your email to confirm it.');
      navigate(next, { replace: true });
    } catch (error) {
      f.fail(error);
    }
  }

  const query = params.get('next') ? `?next=${encodeURIComponent(next)}` : '';
  return (
    <AuthShell
      title="Create an account"
      intro={`One account for everything at ${store.name}, whichever page you found us on.`}
      tab="register"
      query={query}
    >
      <form onSubmit={submit} noValidate className="grid gap-5">
        <Field label="Full name" error={f.errors.name}>
          {(ids) => (
            <input
              {...ids}
              className="s-field"
              autoComplete="name"
              required
              maxLength={160}
              value={f.form.name}
              onChange={f.set('name')}
            />
          )}
        </Field>
        <Field label="Email" error={f.errors.email} hint="We send a link to confirm it.">
          {(ids) => (
            <input
              {...ids}
              className="s-field"
              type="email"
              autoComplete="email"
              required
              maxLength={254}
              value={f.form.email}
              onChange={f.set('email')}
            />
          )}
        </Field>
        <Field label="Password" error={f.errors.password} hint={PASSWORD_HINT}>
          {(ids) => (
            <PasswordInput
              {...ids}
              autoComplete="new-password"
              value={f.form.password}
              onChange={f.set('password')}
            />
          )}
        </Field>
        <FormNotice>{f.notice}</FormNotice>
        <button type="submit" className="s-btn w-full" disabled={f.busy}>
          {f.busy ? 'Creating account…' : 'Create account'}
        </button>
      </form>
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  const { store, slug } = useStore();
  useStoreMeta(`Reset your password | ${store.name}`);
  const f = useAuthForm({ email: '' });
  const [sent, setSent] = useState('');

  async function submit(event) {
    event.preventDefault();
    if (f.busy) return;
    f.setBusy(true);
    f.setNotice('');
    f.setErrors({});
    try {
      const { message } = await forgotPassword(slug, f.form.email);
      setSent(message);
      f.setBusy(false);
    } catch (error) {
      f.fail(error);
    }
  }

  return (
    <AuthShell
      title="Reset your password"
      intro="Enter the email you use for this store. We'll send a link to choose a new password."
      tab="forgot-password"
    >
      {sent ? (
        <FormNotice tone="status">
          {sent} The link works once and expires in an hour. Check your spam folder if it
          doesn&apos;t arrive.
        </FormNotice>
      ) : (
        <form onSubmit={submit} noValidate className="grid gap-5">
          <Field label="Email" error={f.errors.email}>
            {(ids) => (
              <input
                {...ids}
                className="s-field"
                type="email"
                autoComplete="email"
                required
                maxLength={254}
                value={f.form.email}
                onChange={f.set('email')}
              />
            )}
          </Field>
          <FormNotice>{f.notice}</FormNotice>
          <button type="submit" className="s-btn w-full" disabled={f.busy}>
            {f.busy ? 'Sending…' : 'Send reset link'}
          </button>
        </form>
      )}
    </AuthShell>
  );
}

export function ResetPasswordPage() {
  const { store, slug, announce } = useStore();
  useStoreMeta(`Choose a new password | ${store.name}`);
  const account = useAccount();
  const token = useLinkToken();
  const f = useAuthForm({ password: '' });
  const [done, setDone] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (f.busy) return;
    f.setBusy(true);
    f.setNotice('');
    f.setErrors({});
    try {
      await resetPassword(slug, token, f.form.password);
      // Every session of the account ended, this one included.
      account.signedOut();
      signalAccountChange(slug);
      announce('Password changed. Sign in with your new password.');
      setDone(true);
    } catch (error) {
      f.fail(error);
    }
  }

  const invalid = !token || /expired|invalid/i.test(f.notice);
  return (
    <AuthShell title="Choose a new password">
      {done ? (
        <div className="grid gap-5">
          <FormNotice tone="status">
            Your password is changed, and every device that was signed in has been signed out.
          </FormNotice>
          <Link to={`/store/${slug}/account/sign-in`} className="s-btn w-full">
            Sign in
          </Link>
        </div>
      ) : !token ? (
        <div className="grid gap-5">
          <FormNotice>This link is incomplete. Request a new one.</FormNotice>
          <Link to={`/store/${slug}/account/forgot-password`} className="s-btn w-full">
            Request a new link
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="grid gap-5">
          <Field label="New password" error={f.errors.password} hint={PASSWORD_HINT}>
            {(ids) => (
              <PasswordInput
                {...ids}
                autoComplete="new-password"
                value={f.form.password}
                onChange={f.set('password')}
              />
            )}
          </Field>
          <FormNotice>{f.notice}</FormNotice>
          {invalid && f.notice && (
            <Link to={`/store/${slug}/account/forgot-password`} className="s-link text-sm">
              Request a new link
            </Link>
          )}
          <button type="submit" className="s-btn w-full" disabled={f.busy}>
            {f.busy ? 'Saving…' : 'Save new password'}
          </button>
        </form>
      )}
    </AuthShell>
  );
}

export function VerifyEmailPage() {
  const { store, slug } = useStore();
  useStoreMeta(`Confirm your email | ${store.name}`);
  const account = useAccount();
  const token = useLinkToken();
  const [state, setState] = useState(token ? { status: 'working' } : { status: 'missing' });
  const started = useRef(false);
  const { refresh } = account;

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    verifyEmail(slug, token)
      .then((result) => {
        setState({ status: result.status });
        refresh();
      })
      .catch((error) => setState({ status: 'failed', message: describeAuthError(error).message }));
  }, [slug, token, refresh]);

  const accountLink =
    account.status === 'signedIn' ? `/store/${slug}/account` : `/store/${slug}/account/sign-in`;
  const title =
    state.status === 'changed'
      ? 'Your new email is confirmed'
      : state.status === 'verified'
        ? 'Your email is confirmed'
        : state.status === 'working'
          ? 'Confirming your email…'
          : 'This link didn’t work';
  return (
    <AuthShell title={title}>
      {state.status === 'working' && (
        <p role="status" className="s-muted">
          One moment.
        </p>
      )}
      {(state.status === 'verified' || state.status === 'changed') && (
        <div className="grid gap-5">
          <p className="s-muted">
            {state.status === 'changed'
              ? 'Use it the next time you sign in.'
              : 'Thanks. Your account is ready.'}
          </p>
          <Link to={accountLink} className="s-btn w-full">
            {account.status === 'signedIn' ? 'Go to your account' : 'Sign in'}
          </Link>
        </div>
      )}
      {(state.status === 'failed' || state.status === 'missing') && (
        <div className="grid gap-5">
          <FormNotice>
            {state.message ?? 'This link is incomplete. Open the latest email we sent.'}
          </FormNotice>
          <p className="s-muted text-sm">
            Signed in? You can send a new confirmation email from your account.
          </p>
          <Link to={accountLink} className="s-btn-quiet w-full">
            {account.status === 'signedIn' ? 'Go to your account' : 'Sign in'}
          </Link>
        </div>
      )}
    </AuthShell>
  );
}
