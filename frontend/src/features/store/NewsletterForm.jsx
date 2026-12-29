import { subscribe } from './contentApi.js';
import { Done, Failure, Honeypot, TextField } from './PublicFields.jsx';
import { useStore } from './StoreContext.js';
import { usePublicForm } from './usePublicForm.js';

/** `compact` is the footer's single row; the section and page show the full form. */
export function NewsletterForm({ compact = false }) {
  const { store, slug } = useStore();
  const form = usePublicForm({ email: '', website: '' }, (values) => subscribe(slug, values));
  if (form.result)
    return (
      <div className={compact ? 'mt-4' : ''}>
        <Done>
          {form.result.delivery === 'disabled'
            ? `Your address is saved, but ${store.name} cannot send email yet, so the subscription is not confirmed.`
            : 'Check your email for a link to confirm. If nothing arrives, email delivery may not be set up for this store yet.'}
        </Done>
      </div>
    );
  if (compact) {
    const problem = form.errors.email || form.failure;
    return (
      <form onSubmit={form.submit} noValidate>
        <div className="n-foot-form">
          <input
            type="email"
            autoComplete="email"
            aria-label="Newsletter sign-up"
            aria-invalid={problem ? true : undefined}
            placeholder="you@example.com"
            value={form.values.email}
            onChange={form.set('email')}
          />
          <button type="submit" className="s-btn n-btn-amber" disabled={form.busy}>
            {form.busy ? 'Sending…' : 'Join'}
          </button>
        </div>
        <Honeypot value={form.values.website} onChange={form.set('website')} />
        {problem && (
          <p role="alert" className="mt-2 text-sm text-[#ffb4a6]">
            {problem}
          </p>
        )}
      </form>
    );
  }
  return (
    <form onSubmit={form.submit} className="grid max-w-[540px] gap-3" noValidate>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[210px] flex-1">
          <TextField
            label="Email address"
            type="email"
            autoComplete="email"
            value={form.values.email}
            onChange={form.set('email')}
            error={form.errors.email}
            required
          />
        </div>
        <button type="submit" className="s-btn min-h-12" disabled={form.busy}>
          {form.busy ? 'Sending…' : 'Subscribe'}
        </button>
      </div>
      <Honeypot value={form.values.website} onChange={form.set('website')} />
      <Failure>{form.failure}</Failure>
      <p className="s-muted text-[13px]">
        {store.name} will email you a link to confirm. Every confirmation email also has a link to
        remove your address.
      </p>
    </form>
  );
}
