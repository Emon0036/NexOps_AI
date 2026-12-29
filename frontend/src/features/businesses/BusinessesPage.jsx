import { ArrowRight, Building2, MailOpen, Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { businessPath } from '../../app/navigation.js';
import { ROLE_LABELS } from '../../app/permissions.js';
import { useAuth } from '../auth/authContext.js';
import { describeAuthError } from '../auth/authErrors.js';
import { FormAlert } from '../auth/FormAlert.jsx';
import { useResource } from '../../shared/lib/useResource.js';
import { NexLogo } from '../../shared/ui/brand.jsx';
import { Badge } from '../../shared/ui/Badge.jsx';
import { Button } from '../../shared/ui/Button.jsx';
import { Card } from '../../shared/ui/Card.jsx';
import { Modal } from '../../shared/ui/Dialog.jsx';
import { Field, Input, Select } from '../../shared/ui/form.jsx';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states.jsx';
import { useToast } from '../../shared/ui/Toast.jsx';
import {
  BUSINESS_CATEGORIES,
  acceptInvitation,
  createBusiness,
  declineInvitation,
  listBusinesses,
  listMyInvitations,
  withMark,
} from './businessApi.js';

function CreateBusinessDialog({ open, onClose }) {
  const navigate = useNavigate();
  const formId = useId();
  const [form, setForm] = useState({ name: '', category: BUSINESS_CATEGORIES[0] });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [pending, setPending] = useState(false);

  async function onSubmit(event) {
    event.preventDefault();
    const name = form.name.trim();
    if (!name) {
      setErrors({ name: 'Enter the business name.' });
      return;
    }
    setErrors({});
    setFormError('');
    setPending(true);
    try {
      const business = await createBusiness({ name, category: form.category });
      navigate(businessPath(business.id));
    } catch (error) {
      const { message, fields } = describeAuthError(error);
      setErrors(fields);
      setFormError(message);
      setPending(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create a business"
      desc="You become its owner. Each business has its own customers, products, orders and team."
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" form={formId} variant="primary" loading={pending}>
            Create business
          </Button>
        </>
      }
    >
      <form id={formId} className="space-y-4" onSubmit={onSubmit} noValidate>
        <FormAlert message={formError} />
        <Field label="Business name" error={errors.name}>
          {(ids) => (
            <Input
              {...ids}
              maxLength={120}
              value={form.name}
              onChange={(event) => setForm((f) => ({ ...f, name: event.target.value }))}
            />
          )}
        </Field>
        <Field label="Category" error={errors.category}>
          {(ids) => (
            <Select
              {...ids}
              value={form.category}
              onChange={(event) => setForm((f) => ({ ...f, category: event.target.value }))}
            >
              {BUSINESS_CATEGORIES.map((category) => (
                <option key={category}>{category}</option>
              ))}
            </Select>
          )}
        </Field>
      </form>
    </Modal>
  );
}

function Invitations() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const invitations = useResource('my-invitations', (signal) => listMyInvitations(signal));
  const [busy, setBusy] = useState(null);

  if (invitations.status !== 'ready' || invitations.data.length === 0) return null;

  async function respond(invitation, accept) {
    setBusy(invitation.id);
    try {
      if (accept) {
        const business = await acceptInvitation(invitation.id);
        navigate(businessPath(business.id));
        return;
      }
      await declineInvitation(invitation.id);
      toast({ title: `Declined the invitation to ${invitation.businessName}` });
    } catch (error) {
      toast({ title: describeAuthError(error).message, tone: 'error' });
    }
    setBusy(null);
    invitations.reload();
  }

  return (
    <section aria-labelledby="invitations-heading" className="mb-8">
      <h2
        id="invitations-heading"
        className="mb-3 font-head text-[17px] leading-snug font-semibold"
      >
        Invitations for you
      </h2>
      <ul className="space-y-2">
        {invitations.data.map((invitation) => (
          <li key={invitation.id}>
            <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
              <MailOpen className="size-5 shrink-0 text-primary" aria-hidden="true" />
              <p className="min-w-0 flex-1 text-[13px]">
                <span className="font-medium">{invitation.invitedBy}</span> invited you to{' '}
                <span className="font-medium">{invitation.businessName}</span> as{' '}
                {ROLE_LABELS[invitation.role]}.
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  disabled={busy === invitation.id}
                  onClick={() => respond(invitation, false)}
                  aria-label={`Decline the invitation to ${invitation.businessName}`}
                >
                  Decline
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  loading={busy === invitation.id}
                  onClick={() => respond(invitation, true)}
                  aria-label={`Accept the invitation to ${invitation.businessName}`}
                >
                  Accept
                </Button>
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}

function BusinessList({ businesses, onCreate }) {
  if (businesses.status === 'loading') {
    return (
      <div className="grid gap-3 sm:grid-cols-2" aria-busy="true">
        <span className="sr-only" role="status">
          Loading your businesses…
        </span>
        <Skeleton className="h-[86px]" />
        <Skeleton className="h-[86px]" />
      </div>
    );
  }
  if (businesses.status === 'error') {
    return (
      <Card>
        <ErrorState
          body="Your businesses couldn't be loaded. Check your connection and try again."
          action={<Button onClick={businesses.reload}>Try again</Button>}
        />
      </Card>
    );
  }
  if (businesses.data.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={<Building2 />}
          title="No businesses yet"
          body="Create your first business, or accept an invitation from an owner."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Link
                to="/onboarding"
                className="inline-flex h-8 items-center rounded-full border-[1.5px] border-edge-ink bg-primary px-3.5 text-[13px] font-bold text-primary-fg shadow-hard hover:bg-primary-hover"
              >
                Set up a business
              </Link>
              <Button size="sm" onClick={onCreate}>
                Quick create
              </Button>
            </div>
          }
        />
      </Card>
    );
  }
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {businesses.data.map(withMark).map((business) => (
        <li key={business.id}>
          <Link
            to={businessPath(business.id)}
            className="group flex items-center gap-4 rounded-card border-[1.5px] border-edge bg-surface p-5 shadow-card transition hover:-translate-y-0.5 hover:border-fg hover:shadow-pop"
          >
            <span
              className="grid size-12 shrink-0 -rotate-3 place-items-center rounded-[13px_13px_13px_4px] text-[15px] font-bold text-white"
              style={{ background: business.color }}
              aria-hidden="true"
            >
              {business.initials}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-head text-[18px] font-semibold">
                {business.name}
              </span>
              <span className="mt-0.5 block truncate text-xs text-muted">
                {business.category ?? 'No category'}
              </span>
              <span className="mt-2 flex flex-wrap gap-1.5">
                <Badge tone={business.role === 'owner' ? 'primary' : 'neutral'}>
                  {ROLE_LABELS[business.role]}
                </Badge>
              </span>
            </span>
            <ArrowRight
              className="size-4 text-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-fg"
              aria-hidden="true"
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function BusinessesPage() {
  const { user, logout } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const createOpen = searchParams.get('create') === '1';
  const setCreateOpen = (open) => setSearchParams(open ? { create: '1' } : {});
  const businesses = useResource('businesses', (signal) => listBusinesses(signal));

  return (
    <div className="min-h-full bg-bg">
      <header className="flex h-16 items-center justify-between border-b-[1.5px] border-line bg-surface px-6">
        <NexLogo />
        <div className="flex items-center gap-3 text-[13px]">
          <span className="hidden text-muted sm:inline">{user?.email}</span>
          <Button size="sm" variant="ghost" onClick={() => logout().catch(() => {})}>
            Sign out
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-6 py-10">
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-head text-display font-semibold">
              Your <em className="font-accent text-primary">businesses</em>
            </h1>
            <p className="mt-2 text-[14px] text-muted">
              Choose a business to open. Each one keeps its own data and team, and your role can
              differ in each.
            </p>
          </div>
          <Button
            variant="primary"
            icon={<Plus aria-hidden="true" />}
            onClick={() => setCreateOpen(true)}
          >
            Create business
          </Button>
        </div>

        <Invitations />
        <BusinessList businesses={businesses} onCreate={() => setCreateOpen(true)} />
      </main>
      <CreateBusinessDialog open={createOpen} onClose={() => setCreateOpen(false)} />
    </div>
  );
}
