import { sendContactMessage } from './contentApi.js';
import { useStore } from './StoreContext.js';
import { Done, Failure, Honeypot, TextField } from './PublicFields.jsx';
import { usePublicForm } from './usePublicForm.js';

export function ContactForm() {
  const { store, slug } = useStore();
  const form = usePublicForm({ name: '', email: '', message: '', website: '' }, (values) =>
    sendContactMessage(slug, values),
  );
  return (
    <section aria-labelledby="message-heading" className="n-panel mt-7">
      <h2 id="message-heading" className="s-head text-2xl">
        Send a message
      </h2>
      <p className="s-muted mt-2 text-sm">
        Only the {store.name} team sees it, and replies by email.
      </p>
      <div className="mt-6 max-w-xl">
        {form.result ? (
          <Done>Your message has reached {store.name}.</Done>
        ) : (
          <form onSubmit={form.submit} className="grid gap-4" noValidate>
            <TextField
              label="Your name"
              autoComplete="name"
              value={form.values.name}
              onChange={form.set('name')}
              error={form.errors.name}
              required
            />
            <TextField
              label="Email address"
              type="email"
              autoComplete="email"
              value={form.values.email}
              onChange={form.set('email')}
              error={form.errors.email}
              required
            />
            <TextField
              label="Message"
              multiline
              maxLength={2000}
              value={form.values.message}
              onChange={form.set('message')}
              error={form.errors.message}
              required
            />
            <Honeypot value={form.values.website} onChange={form.set('website')} />
            <Failure>{form.failure}</Failure>
            <button type="submit" className="s-btn justify-self-start" disabled={form.busy}>
              {form.busy ? 'Sending…' : 'Send message'}
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
