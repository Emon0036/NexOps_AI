import { ArrowRight, Circle, CircleCheck } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { businessPath } from '../../app/navigation.js';
import { describeAuthError } from '../auth/authErrors.js';
import { FormAlert } from '../auth/FormAlert.jsx';
import { BUSINESS_CATEGORIES, createBusiness } from '../businesses/businessApi.js';
import { NexLogo } from '../../shared/ui/brand.jsx';
import { Button } from '../../shared/ui/Button.jsx';
import { Stepper } from '../../shared/ui/display.jsx';
import { Field, Input, Select } from '../../shared/ui/form.jsx';

const STEPS = ['Business', 'Review'];
const PHONE_PATTERN = /^\+?[0-9][0-9 ()-]{5,30}$/;

function Section({ title, desc, children }) {
  return (
    <section>
      <h1 className="font-head text-display font-semibold">{title}</h1>
      <p className="mt-1.5 mb-7 text-[13px] text-muted">{desc}</p>
      {children}
    </section>
  );
}

function validate(business) {
  return {
    name: business.name.trim() ? '' : 'Enter the business name.',
    phone:
      !business.phone.trim() || PHONE_PATTERN.test(business.phone.trim())
        ? ''
        : 'Enter a valid phone number, for example 01711000000.',
  };
}

export default function OnboardingPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [business, setBusiness] = useState({
    name: '',
    category: BUSINESS_CATEGORIES[0],
    phone: '',
  });
  const [touched, setTouched] = useState(false);
  const [serverErrors, setServerErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [pending, setPending] = useState(false);

  const errors = validate(business);
  const update = (key) => (event) =>
    setBusiness((current) => ({ ...current, [key]: event.target.value }));

  function next() {
    if (errors.name || errors.phone) {
      setTouched(true);
      return;
    }
    setTouched(false);
    setStep(1);
  }

  async function create() {
    setPending(true);
    setFormError('');
    try {
      const created = await createBusiness({
        name: business.name.trim(),
        category: business.category,
        phone: business.phone.trim() || null,
      });
      navigate(businessPath(created.id), { replace: true });
    } catch (error) {
      const { message, fields } = describeAuthError(error);
      setServerErrors(fields);
      setFormError(message);
      setPending(false);
      if (fields.name || fields.phone || fields.category) setStep(0);
    }
  }

  return (
    <div className="min-h-full bg-bg">
      <header className="flex h-16 items-center justify-between border-b-[1.5px] border-line bg-surface px-6">
        <NexLogo />
        <Link to="/businesses" className="rounded text-[13px] text-muted hover:text-fg">
          Skip setup
        </Link>
      </header>
      <main className="mx-auto max-w-3xl px-6 py-10">
        <Stepper steps={STEPS} current={step} className="mb-10 justify-center" />
        <FormAlert message={formError} />
        <div key={step} className="mt-4 animate-rise">
          {step === 0 && (
            <Section
              title="Tell us about your business"
              desc="This appears on invoices and customer messages. You can add more businesses later."
            >
              <form
                className="grid gap-4 sm:grid-cols-2"
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  next();
                }}
              >
                <Field label="Business name" error={(touched && errors.name) || serverErrors.name}>
                  {(ids) => (
                    <Input
                      {...ids}
                      maxLength={120}
                      value={business.name}
                      onChange={update('name')}
                    />
                  )}
                </Field>
                <Field label="Business category" error={serverErrors.category}>
                  {(ids) => (
                    <Select {...ids} value={business.category} onChange={update('category')}>
                      {BUSINESS_CATEGORIES.map((category) => (
                        <option key={category}>{category}</option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field
                  label="Contact phone"
                  optional
                  error={(touched && errors.phone) || serverErrors.phone}
                >
                  {(ids) => (
                    <Input
                      {...ids}
                      inputMode="tel"
                      autoComplete="tel"
                      maxLength={32}
                      value={business.phone}
                      onChange={update('phone')}
                    />
                  )}
                </Field>
                <Field label="Currency" hint="Other currencies are not supported yet.">
                  {(ids) => <Input {...ids} value="BDT — Bangladeshi Taka (৳)" readOnly />}
                </Field>
                <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
              </form>
            </Section>
          )}

          {step === 1 && (
            <Section
              title="Review your setup"
              desc={`Creating ${business.name.trim()} makes you its owner.`}
            >
              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-card border-[1.5px] border-edge bg-surface p-5 text-[13px] shadow-card">
                  <h2 className="mb-3 font-head text-[17px] leading-snug font-semibold">
                    Business
                  </h2>
                  <dl className="space-y-2">
                    {[
                      ['Name', business.name.trim()],
                      ['Category', business.category],
                      ['Phone', business.phone.trim() || 'Not provided'],
                      ['Currency', 'BDT (৳)'],
                    ].map(([label, value]) => (
                      <div key={label} className="flex justify-between gap-3">
                        <dt className="text-muted">{label}</dt>
                        <dd className="truncate font-medium">{value}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
                <div className="rounded-card border-[1.5px] border-edge bg-surface p-5 shadow-card">
                  <h2 className="mb-3 font-head text-[17px] leading-snug font-semibold">
                    Next steps after creating
                  </h2>
                  <ul>
                    {[
                      ['Business profile', true],
                      ['Invite your team (Team page)', false],
                      ['Add products and orders (coming in a later phase)', false],
                      ['Connect Facebook Messenger (coming in a later phase)', false],
                    ].map(([label, done]) => (
                      <li key={label} className="flex items-center gap-2.5 py-1.5 text-[13px]">
                        {done ? (
                          <CircleCheck className="size-4 text-success" aria-hidden="true" />
                        ) : (
                          <Circle className="size-4 text-subtle" aria-hidden="true" />
                        )}
                        <span className={done ? '' : 'text-muted'}>
                          {label}
                          <span className="sr-only">{done ? ' (ready)' : ' (to do)'}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </Section>
          )}
        </div>
        <div className="mt-8 flex items-center justify-between">
          {step > 0 ? (
            <Button onClick={() => setStep(0)} disabled={pending}>
              Back
            </Button>
          ) : (
            <span />
          )}
          {step === 0 ? (
            <Button variant="primary" onClick={next}>
              Continue
              <ArrowRight aria-hidden="true" />
            </Button>
          ) : (
            <Button variant="primary" loading={pending} onClick={create}>
              Create business
            </Button>
          )}
        </div>
      </main>
    </div>
  );
}
