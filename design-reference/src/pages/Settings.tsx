import { useEffect, useState, type ReactNode } from 'react'
import { Building2, User, Lock, Bell, Sparkles, Share2, Wallet, Truck, Store, Shield, CreditCard, Upload, Check, Smartphone, Monitor, LogOut, ShieldCheck, ArrowRight } from 'lucide-react'
import { useStore, type AISettings } from '../store'
import { AIBadge, Avatar, Badge, Button, Card, Field, Input, PageHeader, Progress, Segmented, Select, Textarea, Toggle, DemoNote } from '../components/ui'
import { NexLogo } from '../components/brand'
import { GatewayStatus } from './Payments'
import { cn } from '../lib/utils'

const sections = [
  { id: 'business', label: 'Business Profile', icon: <Building2 /> },
  { id: 'account', label: 'Account Settings', icon: <User /> },
  { id: 'security', label: 'Security', icon: <Lock /> },
  { id: 'notifications', label: 'Notifications', icon: <Bell /> },
  { id: 'ai', label: 'AI Preferences', icon: <Sparkles /> },
  { id: 'channels', label: 'Connected Channels', icon: <Share2 /> },
  { id: 'payments', label: 'Payment Settings', icon: <Wallet /> },
  { id: 'delivery', label: 'Delivery Settings', icon: <Truck /> },
  { id: 'store', label: 'Store Configuration', icon: <Store /> },
  { id: 'permissions', label: 'Team Permissions', icon: <Shield /> },
  { id: 'billing', label: 'Subscription & Billing', icon: <CreditCard /> },
] as const
type Sec = (typeof sections)[number]['id']

const Row = ({ label, desc, children }: { label: string; desc?: string; children: ReactNode }) => (
  <div className="flex flex-col gap-3 border-t border-line py-4 first:border-0 first:pt-0 sm:flex-row sm:items-center sm:justify-between">
    <div className="max-w-md"><div className="text-[13px] font-medium">{label}</div>{desc && <div className="mt-0.5 text-xs text-muted">{desc}</div>}</div>
    <div className="shrink-0">{children}</div>
  </div>
)
const Panel = ({ title, desc, children, badge }: { title: string; desc?: string; children: ReactNode; badge?: ReactNode }) => (
  <Card className="p-6"><div className="mb-5 flex items-start justify-between gap-3"><div><h2 className="text-title font-semibold">{title}</h2>{desc && <p className="mt-1 text-[13px] text-muted">{desc}</p>}</div>{badge}</div>{children}</Card>
)

export default function SettingsPage() {
  const { param, navigate, ai, setAI, toast, integrations, store, setStore, setStage } = useStore()
  const [sec, setSec] = useState<Sec>((param as Sec) || 'business')
  const [dirty, setDirty] = useState(false)
  const [notif, setNotif] = useState({ orders: true, inbox: true, stock: true, ai: true, daily: false, sms: false })
  const [twoFA, setTwoFA] = useState(false)
  useEffect(() => { if (param) setSec(param as Sec) }, [param])
  const touch = () => setDirty(true)
  const upAI = (p: Partial<AISettings>) => { setAI((a) => ({ ...a, ...p })); toast({ title: 'AI preferences updated' }) }

  return (
    <div>
      <PageHeader title="Settings" desc="Manage your business, team, AI behaviour and billing." />
      <div className="grid gap-6 lg:grid-cols-[230px_1fr]">
        <nav className="flex gap-1 overflow-x-auto lg:sticky lg:top-4 lg:h-fit lg:flex-col" aria-label="Settings">
          {sections.map((s) => (
            <button key={s.id} onClick={() => { setSec(s.id); navigate('settings', s.id) }} className={cn('flex shrink-0 cursor-pointer items-center gap-2.5 rounded-ui px-3 py-2 text-left text-[13px] [&_svg]:size-4', sec === s.id ? 'bg-surface font-medium shadow-[0_1px_2px_rgb(15_23_42/0.06)] ring-1 ring-line' : 'text-muted hover:bg-surface-2 hover:text-fg')}>
              <span className={sec === s.id ? 'text-primary' : 'text-subtle'}>{s.icon}</span>{s.label}
            </button>
          ))}
        </nav>
        <div className="min-w-0 space-y-4">
          {sec === 'business' && (
            <Panel title="Business Profile" desc="Shown on invoices, your website and courier labels.">
              <div className="mb-5 flex items-center gap-4"><div className="grid size-16 place-items-center rounded-xl text-lg font-bold text-white" style={{ background: '#5B5FEF' }}>DT</div><Button size="sm" icon={<Upload />}>Upload logo</Button></div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Business name"><Input defaultValue="Dhaka Threads" onChange={touch} /></Field>
                <Field label="Category"><Select defaultValue="Fashion & Clothing" onChange={touch}><option>Fashion & Clothing</option><option>Electronics</option><option>Beauty</option><option>General store</option></Select></Field>
                <Field label="Contact phone"><Input defaultValue="01711-•••-204" onChange={touch} /></Field>
                <Field label="Contact email"><Input defaultValue="hello@dhakathreads.com" onChange={touch} /></Field>
                <Field label="Address" className="sm:col-span-2"><Textarea defaultValue="House 21, Road 3, Mirpur 1, Dhaka 1216" rows={2} onChange={touch} /></Field>
                <Field label="Currency" hint="NexOps currently supports BDT"><Input value="BDT — Bangladeshi Taka (৳)" readOnly /></Field>
                <Field label="Trade licence no." optional><Input placeholder="TRAD/DNCC/000000/2024" onChange={touch} /></Field>
              </div>
            </Panel>
          )}
          {sec === 'account' && (
            <Panel title="Account Settings">
              <div className="mb-5 flex items-center gap-4"><Avatar name="Rafiq Islam" size="xl" /><div><div className="font-semibold">Rafiq Islam</div><div className="text-[13px] text-muted">Business Owner</div></div></div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Full name"><Input defaultValue="Rafiq Islam" onChange={touch} /></Field>
                <Field label="Email"><Input defaultValue="rafiq@dhakathreads.com" onChange={touch} /></Field>
                <Field label="Interface language"><Select defaultValue="English" onChange={touch}><option>English</option><option>বাংলা (Bangla)</option></Select></Field>
                <Field label="Time zone"><Select defaultValue="Asia/Dhaka (GMT+6)"><option>Asia/Dhaka (GMT+6)</option></Select></Field>
              </div>
            </Panel>
          )}
          {sec === 'security' && (
            <Panel title="Security">
              <Row label="Password" desc="Last changed 3 months ago"><Button size="sm" onClick={() => toast({ title: 'Password reset link sent (demo)' })}>Change password</Button></Row>
              <Row label="Two-factor authentication" desc="Require an SMS or authenticator code at sign-in"><Toggle checked={twoFA} onChange={(v) => { setTwoFA(v); toast({ title: v ? '2FA enabled (demo)' : '2FA disabled' }) }} label="Two-factor authentication" /></Row>
              <Row label="Active sessions" desc="Devices currently signed in">
                <div className="space-y-2 text-[13px]">
                  <div className="flex items-center gap-2"><Monitor className="size-4 text-muted" />Chrome · Dhaka <Badge tone="success">This device</Badge></div>
                  <div className="flex items-center gap-2"><Smartphone className="size-4 text-muted" />NexOps Android · Dhaka<Button size="xs" variant="ghost" icon={<LogOut />} onClick={() => toast({ title: 'Session signed out' })}>Sign out</Button></div>
                </div>
              </Row>
            </Panel>
          )}
          {sec === 'notifications' && (
            <Panel title="Notifications" desc="Choose what you’re alerted about.">
              {([['orders', 'New orders', 'Every order from any channel'], ['inbox', 'New messages', 'Unassigned conversations and mentions'], ['stock', 'Low-stock alerts', 'When a variant hits its threshold'], ['ai', 'AI insights', 'New business recommendations'], ['daily', 'Daily summary email', 'Sent at 9 PM every day'], ['sms', 'SMS alerts', 'For urgent issues only']] as const).map(([k, l, d]) => (
                <Row key={k} label={l} desc={d}><Toggle checked={notif[k]} onChange={(v) => { setNotif({ ...notif, [k]: v }); touch() }} label={l} /></Row>
              ))}
            </Panel>
          )}
          {sec === 'ai' && (
            <Panel title="AI Preferences" desc="Control how NexOps AI assists your team. Changes apply immediately." badge={<AIBadge label="Qwen3 (simulated)" />}>
              <Row label="AI assistant" desc="Enable AI insights, assistant and reply suggestions across NexOps"><Toggle checked={ai.enabled} onChange={(v) => upAI({ enabled: v })} label="AI assistant enabled" /></Row>
              <Row label="Preferred response language" desc="Auto matches the customer’s language, including Banglish">
                <Segmented value={ai.language} onChange={(v) => upAI({ language: v })} size="sm" options={(['Auto', 'Bangla', 'Banglish', 'English'] as const).map((v) => ({ value: v, label: v }))} />
              </Row>
              <Row label="Brand communication tone" desc="Used for replies and marketing captions">
                <Select value={ai.tone} onChange={(e) => upAI({ tone: e.target.value as AISettings['tone'] })} className="w-48" aria-label="Brand tone">{['Friendly', 'Professional', 'Warm & local', 'Concise'].map((t) => <option key={t}>{t}</option>)}</Select>
              </Row>
              <Row label="Suggested replies" desc="Show AI drafts in the Unified Inbox"><Toggle checked={ai.suggestions} disabled={!ai.enabled} onChange={(v) => upAI({ suggestions: v })} label="Suggested replies" /></Row>
              <Row label="Require human approval" desc="AI drafts are never sent until a team member approves them">
                <div className="flex items-center gap-2"><Toggle checked={ai.approval} onChange={(v) => { if (!v) toast({ title: 'Approval stays required in this prototype', body: 'Autonomous sending is disabled for safety.', tone: 'info' }) }} label="Require human approval" /><Badge tone="success"><ShieldCheck className="size-3" />Recommended</Badge></div>
              </Row>
              <Row label="Escalation" desc="Hand over to a human when the AI is unsure this many times in a row">
                <Select value={String(ai.escalateAfter)} onChange={(e) => upAI({ escalateAfter: Number(e.target.value) })} className="w-40" aria-label="Escalate after">{[1, 2, 3].map((n) => <option key={n} value={n}>After {n} uncertain {n > 1 ? 'replies' : 'reply'}</option>)}</Select>
              </Row>
              <Row label="Product knowledge sync" desc="Let AI read product names, prices, variants and live stock to answer accurately"><Toggle checked={ai.knowledgeSync} onChange={(v) => upAI({ knowledgeSync: v })} label="Product knowledge sync" /></Row>
              <DemoNote className="mt-2">When product knowledge sync is off, AI will never state stock or prices — it will ask a team member instead.</DemoNote>
            </Panel>
          )}
          {sec === 'channels' && (
            <Panel title="Connected Channels">
              {integrations.filter((i) => i.category === 'Channels' || i.category === 'Commerce').map((i) => <Row key={i.id} label={i.name} desc={i.desc}><GatewayStatus s={i.status} /></Row>)}
              <Button size="sm" className="mt-2" onClick={() => navigate('integrations')}>Manage integrations<ArrowRight /></Button>
            </Panel>
          )}
          {sec === 'payments' && (
            <Panel title="Payment Settings">
              <Row label="Cash on Delivery" desc="Allow customers to pay the courier"><Toggle checked={store.cod} onChange={(v) => setStore((s) => ({ ...s, cod: v }))} label="Cash on delivery" /></Row>
              <Row label="Online payments" desc="bKash, Nagad and cards via your gateway"><Toggle checked={store.online} onChange={(v) => setStore((s) => ({ ...s, online: v }))} label="Online payments" /></Row>
              <Row label="Advance payment for outside Dhaka" desc="Ask for delivery charge in advance"><Toggle checked={false} onChange={() => touch()} label="Advance payment" /></Row>
              {integrations.filter((i) => i.category === 'Payments').map((i) => <Row key={i.id} label={i.name}><GatewayStatus s={i.status} /></Row>)}
            </Panel>
          )}
          {sec === 'delivery' && (
            <Panel title="Delivery Settings">
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Inside Dhaka (৳)"><Input type="number" value={store.deliveryDhaka} onChange={(e) => setStore((s) => ({ ...s, deliveryDhaka: Number(e.target.value) }))} /></Field>
                <Field label="Outside Dhaka (৳)"><Input type="number" value={store.deliveryOutside} onChange={(e) => setStore((s) => ({ ...s, deliveryOutside: Number(e.target.value) }))} /></Field>
                <Field label="Default courier"><Select defaultValue="Steadfast" onChange={touch}><option>Steadfast</option><option>Pathao</option><option>REDX</option></Select></Field>
                <Field label="Pickup address" className="sm:col-span-3"><Input defaultValue="Dhaka Threads, House 21, Road 3, Mirpur 1, Dhaka" onChange={touch} /></Field>
              </div>
            </Panel>
          )}
          {sec === 'store' && (
            <Panel title="Store Configuration">
              <Row label="Store name"><Input value={store.name} onChange={(e) => setStore((s) => ({ ...s, name: e.target.value }))} className="w-64" /></Row>
              <Row label="Subdomain" desc="Your NexOps storefront address"><span className="font-mono text-[13px]">{store.subdomain}.nexops.store</span></Row>
              <Row label="Status"><Badge tone={store.published ? 'success' : 'warning'} dot>{store.published ? 'Published' : 'Draft'}</Badge></Row>
              <Button size="sm" onClick={() => navigate('website')}>Open My Website<ArrowRight /></Button>
            </Panel>
          )}
          {sec === 'permissions' && (
            <Panel title="Team Permissions">
              <Row label="Moderators can create orders" desc="Allow inbox moderators to place orders for customers"><Toggle checked onChange={touch} label="Moderators can create orders" /></Row>
              <Row label="Hide customer phone numbers" desc="Mask numbers for Moderator and Viewer roles"><Toggle checked onChange={touch} label="Hide phone numbers" /></Row>
              <Row label="Require approval for refunds" desc="Only Owner and Admin can approve refunds"><Toggle checked onChange={touch} label="Refund approval" /></Row>
              <Button size="sm" onClick={() => navigate('team')}>View permission matrix<ArrowRight /></Button>
            </Panel>
          )}
          {sec === 'billing' && (
            <>
              <Panel title="Subscription & Billing" badge={<Badge tone="primary">Growth plan</Badge>}>
                <div className="grid gap-4 md:grid-cols-3">
                  {[{ n: 'Starter', p: '৳990', f: ['1 Facebook Page', '500 orders/mo', 'Basic AI'] }, { n: 'Growth', p: '৳2,490', f: ['3 channels', 'Unlimited orders', 'AI inbox + marketing', 'NexOps Store'], cur: true }, { n: 'Scale', p: '৳5,990', f: ['Unlimited channels', 'Ads intelligence', 'Priority support', 'API access'] }].map((pl) => (
                    <div key={pl.n} className={cn('rounded-card border p-4', pl.cur ? 'border-primary ring-1 ring-primary' : 'border-line')}>
                      <div className="flex items-center justify-between"><span className="text-[13px] font-semibold">{pl.n}</span>{pl.cur && <Badge tone="primary">Current</Badge>}</div>
                      <div className="mt-2"><span className="tabular text-2xl font-semibold">{pl.p}</span><span className="text-xs text-muted">/month</span></div>
                      <ul className="mt-3 space-y-1.5 text-xs text-muted">{pl.f.map((x) => <li key={x} className="flex gap-1.5"><Check className="size-3.5 text-success" />{x}</li>)}</ul>
                      {!pl.cur && <Button size="sm" className="mt-4 w-full" onClick={() => toast({ title: `Plan change to ${pl.n} requested (demo)` })}>{pl.n === 'Scale' ? 'Upgrade' : 'Downgrade'}</Button>}
                    </div>
                  ))}
                </div>
                <div className="mt-5 space-y-3">
                  <div><div className="mb-1 flex justify-between text-xs"><span>AI replies this month</span><span className="tabular text-muted">3,420 / 5,000</span></div><Progress value={68} /></div>
                  <div><div className="mb-1 flex justify-between text-xs"><span>Team seats</span><span className="tabular text-muted">6 / 10</span></div><Progress value={60} /></div>
                </div>
              </Panel>
              <Panel title="Billing history">
                {['Nov', 'Oct', 'Sep'].map((m) => <Row key={m} label={`${m} — Growth plan`} desc="Paid via bKash"><span className="tabular text-[13px] font-medium">৳2,490</span></Row>)}
              </Panel>
            </>
          )}
          {dirty && (
            <div className="sticky bottom-4 flex animate-pop-in items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 py-3 shadow-pop">
              <span className="text-[13px]">You have unsaved changes</span>
              <div className="flex gap-2"><Button size="sm" onClick={() => setDirty(false)}>Discard</Button><Button size="sm" variant="primary" onClick={() => { setDirty(false); toast({ title: 'Settings saved' }) }}>Save changes</Button></div>
            </div>
          )}
          <div className="flex items-center justify-between pt-4 text-xs text-subtle"><NexLogo className="opacity-60 [&_svg]:size-5" /><button className="cursor-pointer hover:text-fg" onClick={() => setStage('login')}>Sign out</button></div>
        </div>
      </div>
    </div>
  )
}
