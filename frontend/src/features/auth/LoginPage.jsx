import { Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Button } from '../../shared/ui/Button.jsx';
import { Field, Input } from '../../shared/ui/form.jsx';
import { safeNextPath, useAuth } from './authContext.js';
import { describeAuthError } from './authErrors.js';
import { FormAlert } from './FormAlert.jsx';
import { emailError } from './validation.js';

const linkClass = 'font-bold text-primary hover:underline';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [pending, setPending] = useState(false);

  async function onSubmit(event) {
    event.preventDefault();
    const next = { email: emailError(email), password: password ? '' : 'Enter your password.' };
    setErrors(next);
    setFormError('');
    if (next.email || next.password) return;

    setPending(true);
    try {
      await login({ email: email.trim(), password });
      navigate(safeNextPath(params.get('next')), { replace: true });
    } catch (error) {
      const { message, fields } = describeAuthError(error);
      setErrors(fields);
      setFormError(message);
      setPassword('');
      setPending(false);
    }
  }

  return (
    <>
      <h1 className="font-head text-display font-semibold">
        Welcome <em className="font-accent text-primary">back</em>
      </h1>
      <p className="mt-2 text-[15px] text-muted">Sign in to your NexOps account.</p>

      <form className="mt-7 space-y-4" onSubmit={onSubmit} noValidate>
        <FormAlert message={formError} />
        <Field label="Email" error={errors.email}>
          {(ids) => (
            <Input
              {...ids}
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          )}
        </Field>
        <Field label="Password" error={errors.password}>
          {(ids) => (
            <div className="relative">
              <Input
                {...ids}
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="pr-11"
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((value) => !value)}
                className="absolute top-1/2 right-1 grid size-9 -translate-y-1/2 cursor-pointer place-items-center rounded-full text-muted hover:text-fg"
              >
                {showPassword ? (
                  <EyeOff className="size-4" aria-hidden="true" />
                ) : (
                  <Eye className="size-4" aria-hidden="true" />
                )}
              </button>
            </div>
          )}
        </Field>
        <div className="flex justify-end">
          <Link to="/forgot-password" className={`text-xs ${linkClass}`}>
            Forgot password?
          </Link>
        </div>
        <Button
          type="submit"
          variant="primary"
          className="h-11 w-full text-[15px]"
          disabled={pending}
        >
          {pending ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>

      <p className="mt-7 border-t border-dashed border-line-strong pt-5 text-center text-[13.5px] text-muted">
        New to NexOps?{' '}
        <Link to="/register" className={linkClass}>
          Create an account
        </Link>
      </p>
    </>
  );
}
