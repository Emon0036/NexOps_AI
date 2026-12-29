import { ArrowRight } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { cn } from '../../shared/lib/cn.js';
import { Button } from '../../shared/ui/Button.jsx';
import { Field, Input } from '../../shared/ui/form.jsx';
import { useAuth } from './authContext.js';
import { describeAuthError } from './authErrors.js';
import { FormAlert } from './FormAlert.jsx';
import { MIN_PASSWORD_LENGTH, emailError, passwordError, passwordStrength } from './validation.js';

const strengthLabels = ['Too short', 'Weak', 'Fair', 'Good', 'Strong'];
const strengthColors = ['bg-danger', 'bg-warning', 'bg-info', 'bg-success'];

export default function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [pending, setPending] = useState(false);
  const strength = passwordStrength(form.password);

  const update = (key) => (event) =>
    setForm((current) => ({ ...current, [key]: event.target.value }));

  async function onSubmit(event) {
    event.preventDefault();
    const next = {
      name: form.name.trim() ? '' : 'Enter your name.',
      email: emailError(form.email),
      password: passwordError(form.password),
    };
    setErrors(next);
    setFormError('');
    if (Object.values(next).some(Boolean)) return;

    setPending(true);
    try {
      await register({ name: form.name.trim(), email: form.email.trim(), password: form.password });
      navigate('/businesses', { replace: true });
    } catch (error) {
      const { message, fields } = describeAuthError(error);
      setErrors(fields);
      setFormError(message);
      setForm((current) => ({ ...current, password: '' }));
      setPending(false);
    }
  }

  return (
    <>
      <h1 className="font-head text-display font-semibold">
        Create your <em className="font-accent text-primary">account</em>
      </h1>
      <p className="mt-2 text-[15px] text-muted">Set up your business in a few minutes.</p>

      <form className="mt-7 space-y-4" onSubmit={onSubmit} noValidate>
        <FormAlert message={formError} />
        <Field label="Full name" error={errors.name}>
          {(ids) => (
            <Input {...ids} autoComplete="name" value={form.name} onChange={update('name')} />
          )}
        </Field>
        <Field label="Email" error={errors.email}>
          {(ids) => (
            <Input
              {...ids}
              type="email"
              autoComplete="email"
              value={form.email}
              onChange={update('email')}
            />
          )}
        </Field>
        <Field
          label="Password"
          error={errors.password}
          hint={`At least ${MIN_PASSWORD_LENGTH} characters. A longer passphrase is stronger.`}
        >
          {(ids) => (
            <Input
              {...ids}
              type="password"
              autoComplete="new-password"
              value={form.password}
              onChange={update('password')}
            />
          )}
        </Field>
        <div aria-live="polite">
          <div className="flex gap-1" aria-hidden="true">
            {[0, 1, 2, 3].map((index) => (
              <span
                key={index}
                className={cn(
                  'h-1 flex-1 rounded-full',
                  index < strength ? strengthColors[strength - 1] : 'bg-surface-2',
                )}
              />
            ))}
          </div>
          {form.password && (
            <p className="mt-1 text-xs text-muted">Strength: {strengthLabels[strength]}</p>
          )}
        </div>
        <Button
          type="submit"
          variant="primary"
          className="h-11 w-full text-[15px]"
          disabled={pending}
        >
          {pending ? 'Creating account…' : 'Create account'}
          <ArrowRight aria-hidden="true" />
        </Button>
      </form>

      <p className="mt-7 border-t border-dashed border-line-strong pt-5 text-center text-[13.5px] text-muted">
        Already have an account?{' '}
        <Link to="/login" className="font-bold text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </>
  );
}
