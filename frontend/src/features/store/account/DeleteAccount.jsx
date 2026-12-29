import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { describeAuthError } from '../../auth/authErrors.js';
import { replaceCart } from '../cart.js';
import { useStore } from '../StoreContext.js';
import { replaceWishlist } from '../wishlist.js';
import { signalAccountChange, useAccount } from './AccountContext.js';
import { deleteAccount } from './accountApi.js';
import { Field, FormNotice, PasswordInput } from './AccountFields.jsx';
import { useAccountAction } from './useAccountAction.js';

/**
 * Deletes the signed-in shopper's account. Orders already placed stay with the store, so this
 * says so before asking for the password and a typed word.
 */
export function DeleteAccount() {
  const { store, slug, announce } = useStore();
  const account = useAccount();
  const run = useAccountAction();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ currentPassword: '', confirm: '' });
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  // The account pages send anyone who is signed out to the sign-in page, so this browser is signed
  // out only once the shopper has left them.
  const signOut = useRef(null);
  useEffect(() => () => signOut.current?.(), []);
  const set = (field) => (event) => setForm((f) => ({ ...f, [field]: event.target.value }));

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrors({});
    setNotice('');
    try {
      await run(() => deleteAccount(slug, form));
    } catch (error) {
      const { message, fields } = describeAuthError(error);
      setErrors(fields);
      setNotice(message);
      setBusy(false);
      return;
    }
    account.stopSaving(); // The account is gone: empty this browser only.
    replaceCart(slug, []);
    replaceWishlist(slug, []);
    signalAccountChange(slug);
    announce('Your account was deleted.');
    if (store.closed) {
      account.signedOut();
    } else {
      signOut.current = account.signedOut;
      navigate(`/store/${slug}`, { replace: true });
    }
  }

  function cancel() {
    setOpen(false);
    setForm({ currentPassword: '', confirm: '' });
    setErrors({});
    setNotice('');
  }

  return (
    <section className="n-panel">
      <h2 className="s-head n-h3">Delete account</h2>
      <div className="s-muted mt-2 grid max-w-[60ch] gap-2 text-sm">
        <p>
          Deletes your sign-in, saved addresses, cart, wishlist and saved chats. This can&apos;t be
          undone.
        </p>
        <p>
          Orders you placed still go ahead and stay in the store&apos;s records, but you won&apos;t
          see them here any more. To have your delivery details removed from them, contact the
          store.
        </p>
      </div>
      {!open ? (
        <button type="button" className="s-btn-quiet mt-5" onClick={() => setOpen(true)}>
          Delete account
        </button>
      ) : (
        <form onSubmit={submit} noValidate className="mt-5 grid max-w-lg gap-5">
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
          <Field label="Type DELETE to confirm" error={errors.confirm}>
            {(ids) => (
              <input
                {...ids}
                className="s-field"
                autoComplete="off"
                value={form.confirm}
                onChange={set('confirm')}
              />
            )}
          </Field>
          <FormNotice>{notice}</FormNotice>
          <div className="flex flex-wrap gap-3">
            <button
              type="submit"
              className="s-btn"
              disabled={busy || form.confirm !== 'DELETE' || !form.currentPassword}
            >
              {busy ? 'Deleting…' : 'Delete my account'}
            </button>
            <button type="button" className="s-btn-quiet" onClick={cancel} disabled={busy}>
              Keep my account
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
