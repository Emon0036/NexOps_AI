import { ChevronLeft } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '../../shared/ui/Button.jsx';
import { Field, Input } from '../../shared/ui/form.jsx';
import { PreviewNotice } from '../../shared/ui/states.jsx';

/** Deferred: password reset needs an email delivery service, which is not configured. */
export default function ForgotPasswordPage() {
  return (
    <>
      <Link
        to="/login"
        className="mb-6 inline-flex items-center gap-1 rounded text-[13px] text-muted hover:text-fg"
      >
        <ChevronLeft className="size-4" aria-hidden="true" />
        Back to sign in
      </Link>
      <h1 className="font-head text-display font-semibold">
        Reset your <em className="font-accent text-primary">password</em>
      </h1>
      <p className="mt-2 text-[15px] text-muted">
        Resetting a forgotten password needs email delivery, which isn’t set up yet.
      </p>
      <PreviewNotice className="mt-5">
        Password reset is not available yet. It needs an email delivery service, which will be set
        up in a later phase. If you still know your password, you can change it in Settings after
        signing in.
      </PreviewNotice>
      <form className="mt-5 space-y-4" onSubmit={(event) => event.preventDefault()}>
        <Field label="Email">
          {(ids) => <Input {...ids} type="email" autoComplete="email" disabled />}
        </Field>
        <Button
          type="submit"
          variant="primary"
          className="h-11 w-full text-[15px]"
          unavailable="Password reset email is not set up yet"
        >
          Send reset link
        </Button>
      </form>
    </>
  );
}
