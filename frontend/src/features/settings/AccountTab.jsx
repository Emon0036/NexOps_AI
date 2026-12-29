import { useState } from 'react';
import { useAuth } from '../auth/authContext.js';
import { describeAuthError } from '../auth/authErrors.js';
import { FormAlert } from '../auth/FormAlert.jsx';
import { passwordError } from '../auth/validation.js';
import { Button } from '../../shared/ui/Button.jsx';
import { Card, CardHeader } from '../../shared/ui/Card.jsx';
import { Field, Input } from '../../shared/ui/form.jsx';
import { useToast } from '../../shared/ui/Toast.jsx';

const EMPTY = { currentPassword: '', newPassword: '', confirmPassword: '' };

function ChangePasswordForm() {
  const { changePassword } = useAuth();
  const { toast } = useToast();
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [pending, setPending] = useState(false);
  const update = (key) => (event) =>
    setForm((current) => ({ ...current, [key]: event.target.value }));

  async function onSubmit(event) {
    event.preventDefault();
    const next = {
      currentPassword: form.currentPassword ? '' : 'Enter your current password.',
      newPassword: passwordError(form.newPassword),
      confirmPassword:
        form.confirmPassword === form.newPassword ? '' : 'The new passwords do not match.',
    };
    setErrors(next);
    setFormError('');
    if (Object.values(next).some(Boolean)) return;

    setPending(true);
    try {
      await changePassword({
        currentPassword: form.currentPassword,
        newPassword: form.newPassword,
      });
      setForm(EMPTY);
      toast({ title: 'Password changed', body: 'Your other devices were signed out.' });
    } catch (error) {
      const { message, fields } = describeAuthError(error);
      setErrors(fields);
      setFormError(message);
      setForm(EMPTY);
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="grid gap-4 px-5 pb-5 sm:grid-cols-3" onSubmit={onSubmit} noValidate>
      <div className="sm:col-span-3">
        <FormAlert message={formError} />
      </div>
      <Field label="Current password" error={errors.currentPassword}>
        {(ids) => (
          <Input
            {...ids}
            type="password"
            autoComplete="current-password"
            value={form.currentPassword}
            onChange={update('currentPassword')}
          />
        )}
      </Field>
      <Field label="New password" error={errors.newPassword} hint="At least 10 characters.">
        {(ids) => (
          <Input
            {...ids}
            type="password"
            autoComplete="new-password"
            value={form.newPassword}
            onChange={update('newPassword')}
          />
        )}
      </Field>
      <Field label="Confirm new password" error={errors.confirmPassword}>
        {(ids) => (
          <Input
            {...ids}
            type="password"
            autoComplete="new-password"
            value={form.confirmPassword}
            onChange={update('confirmPassword')}
          />
        )}
      </Field>
      <div className="flex justify-end sm:col-span-3">
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? 'Changing…' : 'Change password'}
        </Button>
      </div>
    </form>
  );
}

/** The signed-in user's own account. Unlike the other tabs, this one is live. */
export function AccountTab() {
  const { user, logoutAll } = useAuth();
  const { toast } = useToast();

  async function signOutEverywhere() {
    try {
      // The route guard moves to /login once the session has ended.
      await logoutAll();
    } catch (error) {
      toast({ title: 'Could not sign out', body: describeAuthError(error).message, tone: 'error' });
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Your account" desc="Sign-in details" />
        <div className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
          <Field label="Full name" hint="Editing your name arrives in a later phase.">
            {(ids) => <Input {...ids} value={user?.name ?? ''} readOnly />}
          </Field>
          <Field label="Email">
            {(ids) => <Input {...ids} type="email" value={user?.email ?? ''} readOnly />}
          </Field>
        </div>
      </Card>
      <Card>
        <CardHeader title="Change password" desc="Signs you out on every other device" />
        <ChangePasswordForm />
      </Card>
      <Card>
        <CardHeader title="Sessions" desc="Sign out of NexOps on every browser and device" />
        <div className="flex justify-end px-5 pb-5">
          <Button onClick={signOutEverywhere}>Sign out of all devices</Button>
        </div>
      </Card>
    </div>
  );
}
