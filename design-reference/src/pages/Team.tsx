import { useState } from 'react'
import { UserPlus, Check, Minus, Mail, MoreHorizontal, Shield, Activity, Trash2, Send } from 'lucide-react'
import { useStore } from '../store'
import { Avatar, Badge, Button, Card, CardHeader, Confirm, Field, Input, Menu, MenuItem, Modal, PageHeader, Select, Tabs, td, th, tr, type Tone } from '../components/ui'
import { activityLog, type Member, type Role } from '../data/mock'
import { cn, timeAgo, uid } from '../lib/utils'

const roles: { r: Role; desc: string }[] = [
  { r: 'Business Owner', desc: 'Full access including billing and workspace deletion' },
  { r: 'Admin', desc: 'Manage everything except billing ownership' },
  { r: 'Manager', desc: 'Orders, products, inventory, deliveries and reports' },
  { r: 'Moderator', desc: 'Inbox, customers and creating orders' },
  { r: 'Viewer', desc: 'Read-only access to dashboards and reports' },
]
const roleTone: Record<Role, Tone> = { 'Business Owner': 'primary', Admin: 'info', Manager: 'success', Moderator: 'warning', Viewer: 'neutral' }
const features = ['Unified Inbox', 'Create & edit orders', 'Products & inventory', 'Customers (CRM)', 'Payments', 'Deliveries', 'Website builder', 'Marketing & ads', 'Reports', 'Team management', 'Billing']
// [Owner, Admin, Manager, Moderator, Viewer]: 2 = full, 1 = view only, 0 = none
const matrix: number[][] = [
  [2, 2, 2, 2, 1], [2, 2, 2, 2, 0], [2, 2, 2, 1, 1], [2, 2, 2, 2, 1], [2, 2, 1, 0, 1], [2, 2, 2, 1, 1], [2, 2, 0, 0, 0], [2, 2, 1, 0, 1], [2, 2, 2, 0, 1], [2, 2, 0, 0, 0], [2, 0, 0, 0, 0],
]

export default function TeamPage() {
  const { members, setMembers, toast } = useStore()
  const [tab, setTab] = useState<'members' | 'roles' | 'activity'>('members')
  const [invite, setInvite] = useState(false)
  const [remove, setRemove] = useState<Member | null>(null)
  return (
    <div>
      <PageHeader title="Team Members" desc="Invite staff and control what each role can do." actions={<Button size="sm" variant="primary" icon={<UserPlus />} onClick={() => setInvite(true)}>Invite member</Button>} />
      <Tabs value={tab} onChange={setTab} className="mb-4" options={[{ value: 'members', label: 'Members', count: members.length }, { value: 'roles', label: 'Roles & permissions' }, { value: 'activity', label: 'Activity log' }]} />
      {tab === 'members' && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead><tr><th className={th}>Member</th><th className={th}>Role</th><th className={th}>Status</th><th className={th}>Last active</th><th className={th}><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.id} className={tr}>
                    <td className={td}><div className="flex items-center gap-2.5"><Avatar name={m.name} hue={m.hue} size="sm" /><div><div className="font-medium">{m.name}{m.id === 'u1' && <span className="ml-1.5 text-xs font-normal text-muted">(you)</span>}</div><div className="text-[11.5px] text-muted">{m.email}</div></div></div></td>
                    <td className={td}>
                      {m.role === 'Business Owner' ? <Badge tone="primary">Business Owner</Badge> : (
                        <Select value={m.role} onChange={(e) => { setMembers((ms) => ms.map((x) => (x.id === m.id ? { ...x, role: e.target.value as Role } : x))); toast({ title: `${m.name} is now ${e.target.value}` }) }} className="w-36 [&_select]:h-7 [&_select]:text-xs" aria-label={`Role for ${m.name}`}>
                          {roles.slice(1).map((r) => <option key={r.r}>{r.r}</option>)}
                        </Select>
                      )}
                    </td>
                    <td className={td}>{m.status === 'active' ? <Badge tone="success" dot>Active</Badge> : <Badge tone="warning" dot>Invited</Badge>}</td>
                    <td className={cn(td, 'text-muted')}>{m.status === 'active' ? `${timeAgo(m.lastActive)} ago` : `Invited ${timeAgo(m.lastActive)} ago`}</td>
                    <td className={cn(td, 'text-right')}>
                      {m.id !== 'u1' && (
                        <Menu trigger={({ toggle }) => <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${m.name}`} onClick={toggle}><MoreHorizontal /></Button>}>
                          {(close) => <>
                            {m.status === 'invited' && <MenuItem icon={<Send />} onClick={() => { close(); toast({ title: `Invitation resent to ${m.email}`, body: 'Simulated — no email sent.' }) }}>Resend invite</MenuItem>}
                            <MenuItem icon={<Trash2 />} danger onClick={() => { close(); setRemove(m) }}>Remove from workspace</MenuItem>
                          </>}
                        </Menu>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {tab === 'roles' && (
        <Card className="overflow-hidden">
          <CardHeader title="Permission matrix" icon={<Shield />} desc="What each role can access across NexOps" />
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead><tr><th className={th}>Feature</th>{roles.map((r) => <th key={r.r} className={cn(th, 'text-center')}>{r.r}</th>)}</tr></thead>
              <tbody>
                {features.map((f, i) => (
                  <tr key={f} className={tr}>
                    <td className={cn(td, 'font-medium')}>{f}</td>
                    {matrix[i].map((v, j) => <td key={j} className={cn(td, 'text-center')}>{v === 2 ? <span className="inline-grid size-5 place-items-center rounded-full bg-success-subtle text-success"><Check className="size-3" strokeWidth={3} /></span> : v === 1 ? <span className="text-[11px] font-medium text-info">View</span> : <Minus className="mx-auto size-3.5 text-subtle" />}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid gap-2 border-t border-line p-5 md:grid-cols-5">{roles.map((r) => <div key={r.r} className="text-xs"><Badge tone={roleTone[r.r]}>{r.r}</Badge><p className="mt-1.5 text-muted">{r.desc}</p></div>)}</div>
        </Card>
      )}
      {tab === 'activity' && (
        <Card>
          <CardHeader title="Activity log" icon={<Activity />} desc="Recent actions by your team" />
          <ul className="px-5 pb-5">
            {activityLog.map((a, i) => (
              <li key={i} className="flex items-center gap-3 border-t border-line py-3 first:border-0"><Avatar name={a.who} size="sm" /><span className="flex-1 text-[13px]"><span className="font-medium">{a.who}</span> <span className="text-muted">{a.what}</span></span><span className="text-xs text-subtle">{timeAgo(a.at)} ago</span></li>
            ))}
          </ul>
        </Card>
      )}
      {invite && <InviteModal onClose={() => setInvite(false)} onInvite={(m) => { setMembers((ms) => [...ms, m]); toast({ title: `Invitation sent to ${m.email}`, body: 'Simulated — no email was delivered.' }) }} />}
      <Confirm open={!!remove} onClose={() => setRemove(null)} danger title={`Remove ${remove?.name}?`} body="They will immediately lose access to this workspace. Conversations assigned to them become unassigned." confirmLabel="Remove member" onConfirm={() => { setMembers((ms) => ms.filter((x) => x.id !== remove!.id)); toast({ title: `${remove!.name} removed` }) }} />
    </div>
  )
}

function InviteModal({ onClose, onInvite }: { onClose: () => void; onInvite: (m: Member) => void }) {
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [role, setRole] = useState<Role>('Moderator')
  const [touched, setTouched] = useState(false)
  const valid = /^\S+@\S+\.\S+$/.test(email)
  return (
    <Modal open onClose={onClose} title="Invite a team member" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon={<Mail />} onClick={() => { setTouched(true); if (valid) { onInvite({ id: uid('u'), name: name || email.split('@')[0], email, role, status: 'invited', lastActive: new Date().toISOString(), hue: 180 }); onClose() } }}>Send invite</Button></>}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Email address" error={touched && !valid ? 'Enter a valid email' : undefined}><Input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" error={touched && !valid} autoFocus /></Field>
          <Field label="Name" optional><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        </div>
        <div>
          <div className="mb-2 text-[12.5px] font-medium">Role</div>
          <div className="space-y-2">
            {roles.slice(1).map((r) => (
              <button key={r.r} onClick={() => setRole(r.r)} className={cn('flex w-full cursor-pointer items-start gap-3 rounded-ui border p-3 text-left', role === r.r ? 'border-primary bg-primary-subtle/50 ring-1 ring-primary' : 'border-line hover:border-line-strong')}>
                <span className={cn('mt-0.5 grid size-4 place-items-center rounded-full border-2', role === r.r ? 'border-primary' : 'border-line-strong')}>{role === r.r && <span className="size-1.5 rounded-full bg-primary" />}</span>
                <span><span className="block text-[13px] font-medium">{r.r}</span><span className="block text-xs text-muted">{r.desc}</span></span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  )
}
