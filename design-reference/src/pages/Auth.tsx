import { useState, type ReactNode } from 'react'
import { ArrowRight, Check, Eye, EyeOff, Loader2, Mail, Upload, Store, Globe, MessageCircle, CircleCheck, Circle, AlertTriangle, ChevronLeft, Sparkles, Truck, Wallet, ShieldCheck, Inbox, Package, LayoutTemplate } from 'lucide-react'
import { useStore } from '../store'
import { Badge, Button, Field, Input, Select, Stepper, cap } from '../components/ui'
import { NexLogo, FacebookMark, InstagramMark, ProviderTile } from '../components/brand'
import { cn, sleep } from '../lib/utils'
import type { IntegrationState } from '../data/mock'

function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-full lg:grid-cols-[1fr_minmax(0,560px)]">
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <NexLogo />
        <div className="flex flex-1 items-center justify-center py-10"><div className="w-full max-w-sm animate-rise">{children}</div></div>
        <p className="text-xs text-subtle">© {new Date().getFullYear()} NexOps AI · Prototype with demo data</p>
      </div>
      <div className="relative hidden overflow-hidden bg-[#14164A] p-12 text-white lg:flex lg:flex-col">
        <div className="absolute -top-32 -right-32 size-[460px] rounded-full bg-[#5B5FEF] opacity-40 blur-[120px]" />
        <div className="absolute bottom-0 left-0 size-72 rounded-full bg-[#22B8CF] opacity-20 blur-[100px]" />
        <div className="relative">
          <Badge className="border-white/15 bg-white/10 text-white/80">One Platform. Every Sale. Smarter Business.</Badge>
          <h2 className="mt-6 text-[34px] leading-[1.15] font-semibold tracking-tight">The commerce operating system for Bangladeshi sellers.</h2>
          <p className="mt-4 max-w-md text-[14px] text-white/65">Messenger, Instagram, your website, inventory, couriers and payments — with an AI teammate that drafts replies and spots opportunities.</p>
        </div>
        <div className="relative mt-auto space-y-3">
          <div className="ml-10 rounded-xl border border-white/10 bg-white/[0.06] p-4 backdrop-blur">
            <div className="flex items-center gap-2 text-[12px] text-white/60"><Sparkles className="size-3.5 text-[#A5A8FF]" />AI reply suggestion</div>
            <div className="mt-2 text-[13px]">“Vai black color L size available? Price koto?”</div>
            <div className="mt-2 flex gap-1.5 text-[11px]"><span className="rounded bg-white/10 px-1.5 py-0.5">Banglish</span><span className="rounded bg-white/10 px-1.5 py-0.5">Product inquiry</span><span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-amber-200">Product unknown</span></div>
          </div>
          <div className="mr-10 grid grid-cols-3 gap-3">
            {[['Revenue', '৳14.8L', '+12%'], ['Orders', '864', '+8%'], ['Reply time', '11m', '−12%']].map(([l, v, t]) => <div key={l} className="rounded-xl border border-white/10 bg-white/[0.06] p-3"><div className="text-[11px] text-white/55">{l}</div><div className="mt-1 text-lg font-semibold">{v}</div><div className="text-[11px] text-emerald-300">{t}</div></div>)}
          </div>
        </div>
      </div>
    </div>
  )
}

function Login() {
  const { setStage } = useStore()
  const [show, setShow] = useState(false)
  const [email, setEmail] = useState('rafiq@dhakathreads.com')
  const [pw, setPw] = useState('demo-password')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  return (
    <AuthLayout>
      <h1 className="text-display font-semibold">Welcome back</h1>
      <p className="mt-1.5 text-[13px] text-muted">Sign in to your NexOps workspace.</p>
      <Button className="mt-6 w-full" icon={<FacebookMark />} onClick={async () => { setBusy(true); await sleep(800); setStage('app') }}>Continue with Facebook</Button>
      <div className="my-5 flex items-center gap-3 text-[11px] text-subtle"><span className="h-px flex-1 bg-line" />or with email<span className="h-px flex-1 bg-line" /></div>
      <form className="space-y-3.5" onSubmit={async (e) => { e.preventDefault(); if (!/^\S+@\S+\.\S+$/.test(email) || pw.length < 6) return setErr('Enter a valid email and a password of at least 6 characters.'); setErr(''); setBusy(true); await sleep(900); setStage('app') }}>
        <Field label="Email"><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></Field>
        <Field label="Password">
          <div className="relative"><Input type={show ? 'text' : 'password'} value={pw} onChange={(e) => setPw(e.target.value)} className="pr-9" autoComplete="current-password" /><button type="button" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)} className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer text-subtle hover:text-fg">{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button></div>
        </Field>
        <div className="flex justify-end"><button type="button" onClick={() => setStage('forgot')} className="cursor-pointer text-xs font-medium text-primary hover:underline">Forgot password?</button></div>
        {err && <p className="text-xs text-danger">{err}</p>}
        <Button type="submit" variant="primary" className="w-full" loading={busy}>Sign in</Button>
      </form>
      <p className="mt-6 text-center text-[13px] text-muted">New to NexOps? <button onClick={() => setStage('signup')} className="cursor-pointer font-medium text-primary hover:underline">Create an account</button></p>
    </AuthLayout>
  )
}

function Signup() {
  const { setStage } = useStore()
  const [f, setF] = useState({ name: '', email: '', phone: '', pw: '' })
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const e = { name: !f.name && 'Enter your name', email: !/^\S+@\S+\.\S+$/.test(f.email) && 'Enter a valid email', phone: !/^01\d{9}$/.test(f.phone) && 'Use an 11-digit BD number, e.g. 01712345678', pw: f.pw.length < 8 && 'At least 8 characters' }
  const strength = Math.min(4, [f.pw.length >= 8, /[A-Z]/.test(f.pw), /\d/.test(f.pw), /[^A-Za-z0-9]/.test(f.pw)].filter(Boolean).length)
  return (
    <AuthLayout>
      <h1 className="text-display font-semibold">Create your account</h1>
      <p className="mt-1.5 text-[13px] text-muted">Start free — set up your business in under 5 minutes.</p>
      <form className="mt-6 space-y-3.5" onSubmit={async (ev) => { ev.preventDefault(); setTouched(true); if (Object.values(e).some(Boolean)) return; setBusy(true); await sleep(900); setStage('onboarding') }}>
        <Field label="Full name" error={touched ? e.name || undefined : undefined}><Input value={f.name} onChange={(x) => setF({ ...f, name: x.target.value })} placeholder="Rafiq Islam" error={touched && !!e.name} /></Field>
        <Field label="Email" error={touched ? e.email || undefined : undefined}><Input value={f.email} onChange={(x) => setF({ ...f, email: x.target.value })} placeholder="you@business.com" error={touched && !!e.email} /></Field>
        <Field label="Mobile number" error={touched ? e.phone || undefined : undefined}><Input value={f.phone} onChange={(x) => setF({ ...f, phone: x.target.value.replace(/\D/g, '') })} placeholder="01XXXXXXXXX" inputMode="tel" error={touched && !!e.phone} /></Field>
        <Field label="Password" error={touched ? e.pw || undefined : undefined}>
          <Input type="password" value={f.pw} onChange={(x) => setF({ ...f, pw: x.target.value })} error={touched && !!e.pw} />
          <div className="mt-1 flex gap-1">{[0, 1, 2, 3].map((i) => <span key={i} className={cn('h-1 flex-1 rounded-full', i < strength ? ['bg-danger', 'bg-warning', 'bg-info', 'bg-success'][strength - 1] : 'bg-surface-2')} />)}</div>
        </Field>
        <Button type="submit" variant="primary" className="w-full" loading={busy}>Create account<ArrowRight /></Button>
        <p className="text-center text-[11px] text-subtle">By continuing you agree to the Terms and Privacy Policy.</p>
      </form>
      <p className="mt-6 text-center text-[13px] text-muted">Already have an account? <button onClick={() => setStage('login')} className="cursor-pointer font-medium text-primary hover:underline">Sign in</button></p>
    </AuthLayout>
  )
}

function Forgot() {
  const { setStage } = useStore()
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  return (
    <AuthLayout>
      <button onClick={() => setStage('login')} className="mb-6 flex cursor-pointer items-center gap-1 text-[13px] text-muted hover:text-fg"><ChevronLeft className="size-4" />Back to sign in</button>
      {sent ? (
        <div className="animate-rise"><div className="grid size-11 place-items-center rounded-xl bg-success-subtle text-success"><Mail className="size-5" /></div><h1 className="mt-4 text-display font-semibold">Check your inbox</h1><p className="mt-1.5 text-[13px] text-muted">If an account exists for <span className="font-medium text-fg">{email}</span>, a reset link is on its way. (Demo — no email is sent.)</p><Button className="mt-6 w-full" onClick={() => setStage('login')}>Return to sign in</Button></div>
      ) : (
        <form onSubmit={async (e) => { e.preventDefault(); if (!/^\S+@\S+\.\S+$/.test(email)) return; setBusy(true); await sleep(900); setBusy(false); setSent(true) }}>
          <h1 className="text-display font-semibold">Reset your password</h1>
          <p className="mt-1.5 text-[13px] text-muted">Enter the email you use for NexOps and we’ll send a reset link.</p>
          <Field label="Email" className="mt-6"><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@business.com" autoFocus /></Field>
          <Button type="submit" variant="primary" className="mt-4 w-full" loading={busy} disabled={!/^\S+@\S+\.\S+$/.test(email)}>Send reset link</Button>
        </form>
      )}
    </AuthLayout>
  )
}

type ChannelChoice = 'social' | 'website' | 'store'
const STEPS = ['Workspace', 'Business', 'Selling channels', 'Integrations', 'Finish']

function Onboarding() {
  const { setStage, navigate, setIntegrations, setStore, toast } = useStore()
  const [step, setStep] = useState(0)
  const [ws, setWs] = useState({ name: 'Dhaka Threads', slug: 'dhakathreads' })
  const [biz, setBiz] = useState({ name: 'Dhaka Threads', category: 'Fashion & Clothing', phone: '01711234204', email: 'hello@dhakathreads.com', logo: false })
  const [channels, setChannels] = useState<ChannelChoice[]>(['social'])
  const [conn, setConn] = useState<Record<string, IntegrationState>>({})
  const [touched, setTouched] = useState(false)
  const toggle = (c: ChannelChoice) => setChannels((x) => (x.includes(c) ? x.filter((y) => y !== c) : [...x, c]))
  const providers = [
    { id: 'messenger', name: 'Facebook Page', icon: <FacebookMark className="size-6" />, show: channels.includes('social') },
    { id: 'instagram', name: 'Instagram account', icon: <InstagramMark className="size-6" />, show: channels.includes('social') },
    { id: 'woocommerce', name: 'WooCommerce', icon: <ProviderTile label="Woo" color="#7F54B3" className="size-8 text-[10px]" />, show: channels.includes('website') },
    { id: 'shopify', name: 'Shopify', icon: <ProviderTile label="S" color="#5E8E3E" className="size-8" />, show: channels.includes('website') },
    { id: 'steadfast', name: 'Courier — Steadfast', icon: <ProviderTile label="SF" color="#0F9D58" className="size-8 text-[10px]" />, show: true },
    { id: 'sslcommerz', name: 'Payment gateway — SSLCOMMERZ', icon: <ProviderTile label="SSL" color="#1E4E9A" className="size-8 text-[9px]" />, show: true },
  ].filter((p) => p.show)
  const connect = async (id: string) => {
    setConn((c) => ({ ...c, [id]: 'connecting' }))
    await sleep(1300)
    // Shopify fails on first attempt to demonstrate the failure state
    setConn((c) => ({ ...c, [id]: id === 'shopify' && c[id] !== 'failed' && !c[`${id}_retried`] ? 'failed' : 'connected', ...(id === 'shopify' ? { [`${id}_retried`]: 'connected' } : {}) }))
  }
  const bizErr = { name: !biz.name && 'Business name is required', phone: !/^01\d{9}$/.test(biz.phone) && 'Enter an 11-digit mobile number' }
  const next = () => {
    if (step === 0 && !ws.name) return setTouched(true)
    if (step === 1 && Object.values(bizErr).some(Boolean)) return setTouched(true)
    if (step === 2 && !channels.length) return setTouched(true)
    setTouched(false)
    setStep((s) => s + 1)
  }
  const finish = () => {
    setIntegrations((is) => is.map((i) => (conn[i.id] === 'connected' ? { ...i, status: 'connected', lastSync: new Date().toISOString() } : i)))
    setStore((s) => ({ ...s, name: biz.name, subdomain: ws.slug }))
    setStage('app')
    navigate(channels.includes('social') ? 'inbox' : channels.includes('website') ? 'integrations' : 'website', channels.includes('website') && !channels.includes('social') ? 'woocommerce' : undefined)
    toast({ title: `Welcome to NexOps, ${biz.name}!`, body: 'Your workspace is ready. Demo data has been loaded.' })
  }
  const connectedCount = Object.entries(conn).filter(([k, v]) => !k.endsWith('_retried') && v === 'connected').length

  return (
    <div className="min-h-full bg-bg">
      <header className="flex h-16 items-center justify-between border-b border-line bg-surface px-6"><NexLogo /><button onClick={() => setStage('app')} className="cursor-pointer text-[13px] text-muted hover:text-fg">Skip setup</button></header>
      <div className="mx-auto max-w-3xl px-6 py-10">
        <Stepper steps={STEPS} current={step} className="mb-10 justify-center" />
        <div key={step} className="animate-rise">
          {step === 0 && (
            <Section title="Create your workspace" desc="A workspace holds one business. You can add more later.">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Workspace name" error={touched && !ws.name ? 'Required' : undefined}><Input value={ws.name} onChange={(e) => setWs({ name: e.target.value, slug: e.target.value.toLowerCase().replace(/[^a-z0-9]/g, '') })} autoFocus /></Field>
                <Field label="Workspace URL" hint="Also used for your free NexOps store address"><div className="flex h-9 items-center rounded-ui border border-line bg-surface-2/50 px-3 text-[13px]"><span className="text-muted">app.nexops.ai/</span><span className="font-medium">{ws.slug || '…'}</span></div></Field>
              </div>
            </Section>
          )}
          {step === 1 && (
            <Section title="Tell us about your business" desc="This appears on invoices, courier labels and your storefront.">
              <div className="mb-5 flex items-center gap-4">
                <button onClick={() => setBiz({ ...biz, logo: !biz.logo })} className={cn('grid size-16 cursor-pointer place-items-center rounded-xl border-2 border-dashed text-muted transition-colors hover:border-primary hover:text-primary', biz.logo ? 'border-transparent bg-primary text-lg font-bold text-white hover:text-white' : 'border-line-strong')}>{biz.logo ? biz.name.slice(0, 2).toUpperCase() : <Upload className="size-5" />}</button>
                <div className="text-[13px]"><div className="font-medium">Business logo</div><div className="text-xs text-muted">PNG or SVG, square works best</div></div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Business name" error={touched ? bizErr.name || undefined : undefined}><Input value={biz.name} onChange={(e) => setBiz({ ...biz, name: e.target.value })} /></Field>
                <Field label="Business category"><Select value={biz.category} onChange={(e) => setBiz({ ...biz, category: e.target.value })}>{['Fashion & Clothing', 'Electronics & Gadgets', 'Beauty & Personal care', 'Home & Living', 'Food & Grocery', 'General store'].map((c) => <option key={c}>{c}</option>)}</Select></Field>
                <Field label="Contact phone" error={touched ? bizErr.phone || undefined : undefined}><Input value={biz.phone} onChange={(e) => setBiz({ ...biz, phone: e.target.value.replace(/\D/g, '') })} inputMode="tel" /></Field>
                <Field label="Contact email" optional><Input value={biz.email} onChange={(e) => setBiz({ ...biz, email: e.target.value })} /></Field>
                <Field label="Currency"><Input value="BDT — Bangladeshi Taka (৳)" readOnly /></Field>
              </div>
            </Section>
          )}
          {step === 2 && (
            <Section title="How do you sell today?" desc="Select all that apply — we’ll tailor your setup.">
              <div className="grid gap-3 md:grid-cols-3">
                {([['social', 'I sell through Facebook or Instagram.', 'Manage Messenger & Instagram DMs with AI replies and create orders from chats.', <MessageCircle key="m" />], ['website', 'I already have an e-commerce website.', 'Connect WooCommerce or Shopify and sync products, orders and stock.', <Globe key="g" />], ['store', 'I need NexOps to create a storefront.', 'Launch a beautiful store on your own NexOps address in minutes.', <Store key="s" />]] as const).map(([v, t, d, icon]) => {
                  const on = channels.includes(v)
                  return (
                    <button key={v} onClick={() => toggle(v)} aria-pressed={on} className={cn('relative flex cursor-pointer flex-col rounded-card border bg-surface p-5 text-left transition', on ? 'border-primary ring-2 ring-primary/20' : 'border-line hover:border-line-strong')}>
                      <span className={cn('absolute top-4 right-4 grid size-5 place-items-center rounded-md border', on ? 'border-primary bg-primary text-white' : 'border-line-strong')}>{on && <Check className="size-3.5" strokeWidth={3} />}</span>
                      <span className={cn('grid size-10 place-items-center rounded-xl [&_svg]:size-5', on ? 'bg-primary-subtle text-primary' : 'bg-surface-2 text-muted')}>{icon}</span>
                      <span className="mt-4 text-[14px] leading-snug font-semibold">{t}</span>
                      <span className="mt-2 text-xs text-muted">{d}</span>
                    </button>
                  )
                })}
              </div>
              {touched && !channels.length && <p className="mt-3 text-xs text-danger">Choose at least one option.</p>}
            </Section>
          )}
          {step === 3 && (
            <Section title="Connect your tools" desc="Connections are simulated in this prototype. You can skip and connect later.">
              <div className="space-y-2">
                {providers.map((p) => {
                  const s = conn[p.id] ?? 'not_connected'
                  return (
                    <div key={p.id} className={cn('flex items-center gap-4 rounded-card border bg-surface p-4 transition-colors', s === 'failed' ? 'border-danger/40' : s === 'connected' ? 'border-success/40' : 'border-line')}>
                      <span className="grid size-10 place-items-center">{p.icon}</span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[13.5px] font-medium">{p.name}</div>
                        <div className={cn('mt-0.5 flex items-center gap-1.5 text-xs', s === 'connected' ? 'text-success' : s === 'failed' ? 'text-danger' : 'text-muted')}>
                          {s === 'connected' ? <CircleCheck className="size-3.5" /> : s === 'failed' ? <AlertTriangle className="size-3.5" /> : s === 'connecting' ? <Loader2 className="size-3.5 animate-spin" /> : <Circle className="size-3.5" />}
                          {s === 'not_connected' ? 'Not connected' : s === 'failed' ? 'Connection failed — store URL unreachable' : cap(s)}
                        </div>
                      </div>
                      {s !== 'connected' && <Button size="sm" variant={s === 'failed' ? 'secondary' : 'primary'} loading={s === 'connecting'} onClick={() => connect(p.id)}>{s === 'failed' ? 'Retry' : 'Connect'}</Button>}
                    </div>
                  )
                })}
              </div>
            </Section>
          )}
          {step === 4 && (
            <Section title="You’re all set!" desc={`${biz.name} is ready. Here’s what to do next.`}>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-card border border-line bg-surface p-5">
                  <div className="mb-3 text-[13px] font-semibold">Setup checklist</div>
                  {[['Workspace created', true], ['Business profile', true], [`Selling channels (${channels.length})`, true], [`Integrations connected (${connectedCount})`, connectedCount > 0], ['Add your first products', false], ['Invite your team', false]].map(([l, d]) => <div key={l as string} className="flex items-center gap-2.5 py-1.5 text-[13px]">{d ? <CircleCheck className="size-4 text-success" /> : <Circle className="size-4 text-subtle" />}<span className={d ? '' : 'text-muted'}>{l as string}</span></div>)}
                </div>
                <div className="rounded-card border border-line bg-surface p-5">
                  <div className="mb-3 text-[13px] font-semibold">Recommended next actions</div>
                  {[
                    channels.includes('social') && [<Inbox key="i" />, 'Reply to your first customer with AI'],
                    channels.includes('website') && [<Package key="p" />, 'Review imported products'],
                    channels.includes('store') && [<LayoutTemplate key="l" />, 'Pick a store template'],
                    [<Truck key="t" />, 'Set delivery charges'],
                    [<Wallet key="w" />, 'Enable Cash on Delivery'],
                  ].filter(Boolean).map((x) => { const [icon, l] = x as [ReactNode, string]; return <div key={l} className="flex items-center gap-2.5 py-1.5 text-[13px]"><span className="grid size-6 place-items-center rounded-md bg-primary-subtle text-primary [&_svg]:size-3.5">{icon}</span>{l}</div> })}
                </div>
              </div>
              <div className="mt-4 flex items-center gap-2 rounded-ui bg-surface-2/60 p-3 text-xs text-muted"><ShieldCheck className="size-4 text-success" />Demo data has been loaded so you can explore every feature safely.</div>
            </Section>
          )}
        </div>
        <div className="mt-8 flex items-center justify-between">
          {step > 0 ? <Button onClick={() => setStep((s) => s - 1)}>Back</Button> : <span />}
          {step < 4 ? <Button variant="primary" onClick={next}>{step === 3 ? (connectedCount ? 'Continue' : 'Skip for now') : 'Continue'}<ArrowRight /></Button> : <Button variant="primary" size="md" className="h-10 px-5" onClick={finish}>Enter dashboard<ArrowRight /></Button>}
        </div>
      </div>
    </div>
  )
}
const Section = ({ title, desc, children }: { title: string; desc: string; children: ReactNode }) => (
  <section><h1 className="text-display font-semibold">{title}</h1><p className="mt-1.5 mb-7 text-[13px] text-muted">{desc}</p>{children}</section>
)

export default function AuthFlow() {
  const { stage } = useStore()
  if (stage === 'signup') return <Signup />
  if (stage === 'forgot') return <Forgot />
  if (stage === 'onboarding') return <Onboarding />
  return <Login />
}
