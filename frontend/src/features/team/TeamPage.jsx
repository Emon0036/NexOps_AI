import { Check, Minus, UserPlus, UsersRound } from 'lucide-react';
import { useId, useState } from 'react';
import { useBusiness } from '../../app/businessContext.js';
import { findNavItem } from '../../app/navigation.js';
import { ROLE_DESCRIPTIONS, ROLE_LABELS, SECTION_ACCESS } from '../../app/permissions.js';
import { useAuth } from '../auth/authContext.js';
import { describeAuthError } from '../auth/authErrors.js';
import { FormAlert } from '../auth/FormAlert.jsx';
import {
  changeMemberRole,
  inviteMember,
  listTeam,
  removeMember,
  revokeInvitation,
} from '../businesses/businessApi.js';
import { cn } from '../../shared/lib/cn.js';
import { formatDate } from '../../shared/lib/format.js';
import { useResource } from '../../shared/lib/useResource.js';
import { Badge } from '../../shared/ui/Badge.jsx';
import { Button } from '../../shared/ui/Button.jsx';
import { Card, CardHeader, PageHeader } from '../../shared/ui/Card.jsx';
import { Modal } from '../../shared/ui/Dialog.jsx';
import { Avatar } from '../../shared/ui/display.jsx';
import { Field, Input, Select } from '../../shared/ui/form.jsx';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states.jsx';
import { td, th, tr } from '../../shared/ui/table.js';
import { useToast } from '../../shared/ui/Toast.jsx';

const ROLES = ['owner', 'manager', 'agent', 'viewer'];
const GRANTABLE = ['manager', 'agent', 'viewer'];
const ROLE_TONE = { owner: 'primary', manager: 'info', agent: 'success', viewer: 'neutral' };

function InviteDialog({ businessId, open, onClose, onInvited }) {
  const formId = useId();
  const [form, setForm] = useState({ email: '', role: 'agent' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [pending, setPending] = useState(false);

  async function onSubmit(event) {
    event.preventDefault();
    if (!form.email.trim()) {
      setErrors({ email: 'Enter an email address.' });
      return;
    }
    setErrors({});
    setFormError('');
    setPending(true);
    try {
      await inviteMember(businessId, { email: form.email.trim(), role: form.role });
      setForm({ email: '', role: 'agent' });
      onInvited();
    } catch (error) {
      const { message, fields } = describeAuthError(error);
      setErrors(fields);
      setFormError(message);
    }
    setPending(false);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Invite a team member"
      desc="Email delivery isn't set up yet, so let them know yourself. The invitation appears for them after they sign in with this email, and they choose whether to join."
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" form={formId} variant="primary" loading={pending}>
            Send invitation
          </Button>
        </>
      }
    >
      <form id={formId} className="space-y-4" onSubmit={onSubmit} noValidate>
        <FormAlert message={formError} />
        <Field label="Email" error={errors.email}>
          {(ids) => (
            <Input
              {...ids}
              type="email"
              autoComplete="off"
              maxLength={254}
              value={form.email}
              onChange={(event) => setForm((f) => ({ ...f, email: event.target.value }))}
            />
          )}
        </Field>
        <Field label="Role" error={errors.role} hint={ROLE_DESCRIPTIONS[form.role]}>
          {(ids) => (
            <Select
              {...ids}
              value={form.role}
              onChange={(event) => setForm((f) => ({ ...f, role: event.target.value }))}
            >
              {GRANTABLE.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABELS[role]}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </form>
    </Modal>
  );
}

function RemoveDialog({ member, onClose, onConfirm, pending }) {
  return (
    <Modal
      open={Boolean(member)}
      onClose={onClose}
      title="Remove team member"
      desc={
        member
          ? `${member.name} loses access to this business immediately. You can invite them again later.`
          : ''
      }
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="danger" loading={pending} onClick={onConfirm}>
            Remove
          </Button>
        </>
      }
    >
      <p className="text-[13px] text-muted">Their account itself is not affected.</p>
    </Modal>
  );
}

function MembersTable({ members, canManage, currentUserId, onRoleChange, onRemove, busy }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead>
          <tr>
            <th className={th}>Name</th>
            <th className={th}>Role</th>
            <th className={th}>Joined</th>
            {canManage && (
              <th className={cn(th, 'text-right')}>
                <span className="sr-only">Actions</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {members.map((member) => {
            const locked = member.role === 'owner';
            return (
              <tr key={member.userId} className={tr}>
                <td className={td}>
                  <div className="flex items-center gap-2.5">
                    <Avatar name={member.name} size="sm" />
                    <div>
                      <p className="font-medium">
                        {member.name}
                        {member.userId === currentUserId && (
                          <span className="ml-1 font-normal text-muted">(you)</span>
                        )}
                      </p>
                      <p className="text-[11.5px] text-muted">{member.email}</p>
                    </div>
                  </div>
                </td>
                <td className={td}>
                  {canManage && !locked ? (
                    <Select
                      aria-label={`Role of ${member.name}`}
                      value={member.role}
                      disabled={busy === member.userId}
                      onChange={(event) => onRoleChange(member, event.target.value)}
                      className="h-8 w-32"
                    >
                      {GRANTABLE.map((role) => (
                        <option key={role} value={role}>
                          {ROLE_LABELS[role]}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <Badge tone={ROLE_TONE[member.role]}>{ROLE_LABELS[member.role]}</Badge>
                  )}
                </td>
                <td className={cn(td, 'text-muted')}>{formatDate(member.joinedAt)}</td>
                {canManage && (
                  <td className={cn(td, 'text-right')}>
                    {locked ? (
                      <span className="text-xs text-muted">Owner can’t be removed</span>
                    ) : (
                      <Button
                        size="xs"
                        variant="ghost"
                        disabled={busy === member.userId}
                        onClick={() => onRemove(member)}
                        aria-label={`Remove ${member.name}`}
                      >
                        Remove
                      </Button>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function InvitationsCard({ invitations, onRevoke, busy }) {
  if (invitations.length === 0) return null;
  return (
    <Card className="mt-4 overflow-hidden">
      <CardHeader
        title="Pending invitations"
        desc="They join after signing in with the invited email and accepting"
      />
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr>
              <th className={th}>Email</th>
              <th className={th}>Role</th>
              <th className={th}>Expires</th>
              <th className={cn(th, 'text-right')}>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {invitations.map((invitation) => (
              <tr key={invitation.id} className={tr}>
                <td className={td}>{invitation.email}</td>
                <td className={td}>
                  <Badge tone={ROLE_TONE[invitation.role]}>{ROLE_LABELS[invitation.role]}</Badge>
                </td>
                <td className={cn(td, 'text-muted')}>{formatDate(invitation.expiresAt)}</td>
                <td className={cn(td, 'text-right')}>
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={busy === invitation.id}
                    onClick={() => onRevoke(invitation)}
                    aria-label={`Revoke the invitation for ${invitation.email}`}
                  >
                    Revoke
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function RolesCard() {
  return (
    <Card className="mt-4 overflow-hidden">
      <CardHeader title="Roles & permissions" desc="Which pages each role can open" />
      <ul className="grid gap-3 px-5 pb-4 sm:grid-cols-2 xl:grid-cols-4">
        {ROLES.map((role) => (
          <li key={role} className="rounded-ui border border-line p-3">
            <Badge tone={ROLE_TONE[role]}>{ROLE_LABELS[role]}</Badge>
            <p className="mt-2 text-xs text-muted">{ROLE_DESCRIPTIONS[role]}</p>
          </li>
        ))}
      </ul>
      <div className="overflow-x-auto">
        <table className="w-full">
          <caption className="sr-only">Page access by role</caption>
          <thead>
            <tr>
              <th className={th}>Page</th>
              {ROLES.map((role) => (
                <th key={role} className={cn(th, 'text-center')}>
                  {ROLE_LABELS[role]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Object.entries(SECTION_ACCESS).map(([section, roles]) => (
              <tr key={section} className={tr}>
                <th scope="row" className={cn(td, 'text-left font-medium')}>
                  {findNavItem(section).label}
                </th>
                {ROLES.map((role) => (
                  <td key={role} className={cn(td, 'text-center')}>
                    {roles.includes(role) ? (
                      <Check className="mx-auto size-4 text-success" aria-label="Allowed" />
                    ) : (
                      <Minus className="mx-auto size-4 text-subtle" aria-label="Not allowed" />
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export default function TeamPage() {
  const { business, role } = useBusiness();
  const { user } = useAuth();
  const { toast } = useToast();
  const team = useResource(`team:${business.id}`, (signal) => listTeam(business.id, signal));
  const [inviteOpen, setInviteOpen] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [busy, setBusy] = useState(null);
  // UX only: the API checks the role again on every change.
  const canManage = role === 'owner';

  async function run(id, action, success) {
    setBusy(id);
    try {
      await action();
      if (success) toast({ title: success });
    } catch (error) {
      toast({ title: describeAuthError(error).message, tone: 'error' });
    }
    setBusy(null);
    team.reload();
  }

  return (
    <>
      <PageHeader
        title="Team"
        desc="People who can work in this business and what each role can do."
        actions={
          canManage && (
            <Button
              size="sm"
              variant="primary"
              icon={<UserPlus aria-hidden="true" />}
              onClick={() => setInviteOpen(true)}
            >
              Invite member
            </Button>
          )
        }
      />
      <Card className="overflow-hidden">
        <CardHeader
          title="Members"
          desc={
            team.status === 'ready'
              ? `${team.data.members.length} ${team.data.members.length === 1 ? 'person' : 'people'}`
              : undefined
          }
        />
        {team.status === 'loading' && (
          <div className="space-y-2 px-5 pb-5" aria-busy="true">
            <span className="sr-only" role="status">
              Loading team…
            </span>
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        )}
        {team.status === 'error' &&
          (team.error?.status === 404 || team.error?.status === 403 ? (
            <EmptyState
              icon={<UsersRound />}
              title="You can't view this team"
              body="Your access to this business has changed."
            />
          ) : (
            <ErrorState
              body="The team couldn't be loaded. Check your connection and try again."
              action={<Button onClick={team.reload}>Try again</Button>}
            />
          ))}
        {team.status === 'ready' && (
          <MembersTable
            members={team.data.members}
            canManage={canManage}
            currentUserId={user?.id}
            busy={busy}
            onRemove={setRemoving}
            onRoleChange={(member, next) =>
              run(
                member.userId,
                () => changeMemberRole(business.id, member.userId, next),
                `${member.name} is now ${ROLE_LABELS[next]}`,
              )
            }
          />
        )}
      </Card>
      {team.status === 'ready' && canManage && (
        <InvitationsCard
          invitations={team.data.invitations}
          busy={busy}
          onRevoke={(invitation) =>
            run(
              invitation.id,
              () => revokeInvitation(business.id, invitation.id),
              `Invitation for ${invitation.email} revoked`,
            )
          }
        />
      )}
      <RolesCard />

      {canManage && (
        <InviteDialog
          businessId={business.id}
          open={inviteOpen}
          onClose={() => setInviteOpen(false)}
          onInvited={() => {
            setInviteOpen(false);
            toast({ title: 'Invitation created' });
            team.reload();
          }}
        />
      )}
      <RemoveDialog
        member={removing}
        pending={Boolean(removing) && busy === removing.userId}
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          const member = removing;
          await run(
            member.userId,
            () => removeMember(business.id, member.userId),
            `${member.name} was removed`,
          );
          setRemoving(null);
        }}
      />
    </>
  );
}
