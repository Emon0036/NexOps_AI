import { useEffect, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Banknote, Eye, Users, MousePointerClick, Receipt, ShoppingCart, TrendingUp, Sparkles, Plus, Lightbulb, Database, ArrowRight, FileEdit, ShieldCheck, Check, Target, Image as ImageIcon, MessageSquare, Globe, Megaphone, Heart } from 'lucide-react'
import { useStore } from '../store'
import { AIBadge, Badge, Button, Card, CardHeader, Drawer, Field, Input, Modal, PageHeader, ProductThumb, Segmented, Select, Sparkline, Stat, Stepper, Textarea, td, th, tr, DemoNote, cap, type Tone } from '../components/ui'
import { ChartTooltip, Legend, axis, grid } from '../components/charts'
import { FacebookMark } from '../components/brand'
import type { Campaign } from '../data/mock'
import { cn, fmtBDT, fmtBDTCompact, fmtCompact, fmtNum, sleep, uid } from '../lib/utils'

const statusTone: Record<Campaign['status'], Tone> = { active: 'success', paused: 'neutral', learning: 'info', draft: 'warning', completed: 'neutral' }
const cpr = (c: Campaign) => c.spend / Math.max(1, c.results)
const daily = Array.from({ length: 14 }, (_, i) => ({ d: `D${i + 1}`, spend: Math.round(5200 + i * 120 + Math.sin(i / 2) * 600), revenue: Math.round(52000 + i * 900 + Math.cos(i / 2) * 7000) }))

export default function AdsPage() {
  const { campaigns, param, navigate, toast } = useStore()
  const [open, setOpen] = useState<string | undefined>(param)
  const [wizard, setWizard] = useState(false)
  const [range, setRange] = useState<'7d' | '30d'>('30d')
  useEffect(() => setOpen(param), [param])
  const live = campaigns.filter((c) => c.status !== 'draft')
  const t = live.reduce((a, c) => ({ spend: a.spend + c.spend, imp: a.imp + c.impressions, reach: a.reach + c.reach, clicks: a.clicks + c.clicks, orders: a.orders + c.orders, rev: a.rev + c.revenue }), { spend: 0, imp: 0, reach: 0, clicks: 0, orders: 0, rev: 0 })
  const f = range === '7d' ? 0.24 : 1
  const recs = [
    { id: 'cm2', title: 'Review an ad with increasing cost per order', ev: ['“Panjabi Festive — Sales” cost per order ৳212 → ৳268 (+26%, 7 days)', 'Frequency 3.4 · CTR 2.2% → 1.8%'], action: 'Open campaign and draft a creative refresh', icon: <Receipt /> },
    { id: 'cm1', title: 'Test a new creative for a high-demand product', ev: ['Indigo Kurti inquiries +38% this week', 'Only 1 creative running for 21 days'], action: 'Draft a carousel variant', icon: <ImageIcon /> },
    { id: 'cm5', title: 'Check a campaign with declining conversion rate', ev: ['“Three-Piece Lookalike” landing conversion 0.9% → 0.7%', 'Cost per click stable at ৳2.4'], action: 'Review landing product page', icon: <TrendingUp /> },
    { id: 'cm3', title: 'Consider retargeting an eligible audience', ev: ['2,140 people messaged in 30 days without ordering', 'Audience meets minimum size for retargeting'], action: 'Draft a retargeting ad set', icon: <Users /> },
  ]
  return (
    <div>
      <PageHeader title="Ads Intelligence" desc={<span className="flex items-center gap-1.5"><FacebookMark className="size-3.5" />Meta ad account · demo data · read-only analysis</span>} actions={<><Segmented value={range} onChange={setRange} size="sm" options={[{ value: '7d', label: '7D' }, { value: '30d', label: '30D' }]} /><Button size="sm" variant="primary" icon={<Plus />} onClick={() => setWizard(true)}>New campaign draft</Button></>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <Stat label="Ad spend" value={fmtBDTCompact(t.spend * f)} icon={<Banknote />} trend={9.4} invert />
        <Stat label="Impressions" value={fmtCompact(Math.round(t.imp * f))} icon={<Eye />} trend={12.1} />
        <Stat label="Reach" value={fmtCompact(Math.round(t.reach * f))} icon={<Users />} trend={7.3} />
        <Stat label="CTR" value={`${((t.clicks / t.imp) * 100).toFixed(2)}%`} icon={<MousePointerClick />} trend={-4.2} />
        <Stat label="Cost per order" value={fmtBDT(t.spend / t.orders)} icon={<Receipt />} trend={11.8} invert />
        <Stat label="Attributed orders" value={fmtNum(Math.round(t.orders * f))} icon={<ShoppingCart />} trend={5.6} />
        <Stat label="ROAS" value={`${(t.rev / t.spend).toFixed(1)}×`} icon={<TrendingUp />} foot="where measurable" />
      </div>
      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Spend vs attributed revenue" desc="Daily, last 14 days" action={<Legend items={[{ label: 'Revenue', color: 'var(--c-primary)' }, { label: 'Spend', color: '#F59E0B' }]} />} />
          <div className="h-64 px-2 pb-3">
            <ResponsiveContainer>
              <LineChart data={daily} margin={{ left: 0, right: 12 }}>
                <CartesianGrid {...grid} /><XAxis dataKey="d" {...axis} />
                <YAxis yAxisId="l" {...axis} width={44} tickFormatter={fmtBDTCompact} />
                <YAxis yAxisId="r" orientation="right" {...axis} width={40} tickFormatter={fmtBDTCompact} />
                <Tooltip content={<ChartTooltip format={fmtBDT} names={{ revenue: 'Revenue', spend: 'Spend' }} />} />
                <Line yAxisId="l" dataKey="revenue" stroke="var(--c-primary)" strokeWidth={2} dot={false} />
                <Line yAxisId="r" dataKey="spend" stroke="#F59E0B" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <CardHeader title="Orders by campaign" desc="Attributed, last 30 days" />
          <div className="h-64 px-2 pb-3">
            <ResponsiveContainer>
              <BarChart data={live.map((c) => ({ n: c.name.split(' — ')[0].split(' ').slice(0, 2).join(' '), orders: c.orders }))} layout="vertical" margin={{ left: 8, right: 16 }}>
                <CartesianGrid {...grid} horizontal={false} vertical /><XAxis type="number" {...axis} /><YAxis type="category" dataKey="n" {...axis} width={90} />
                <Tooltip content={<ChartTooltip names={{ orders: 'Orders' }} />} cursor={{ fill: 'var(--c-surface-2)' }} />
                <Bar dataKey="orders" fill="var(--c-primary)" radius={[0, 4, 4, 0]} maxBarSize={16} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <Card className="relative mt-4 overflow-hidden">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-primary-subtle/60 to-transparent" />
        <CardHeader className="relative" icon={<Sparkles className="text-primary" />} title="AI ad recommendations" desc="Analysis only — NexOps never changes budgets or activates ads automatically" action={<AIBadge />} />
        <div className="relative grid gap-3 px-5 pb-5 md:grid-cols-2 xl:grid-cols-4">
          {recs.map((r) => (
            <div key={r.title} className="flex flex-col rounded-card border border-line bg-surface p-3.5">
              <span className="grid size-7 place-items-center rounded-md bg-primary-subtle text-primary [&_svg]:size-3.5">{r.icon}</span>
              <div className="mt-2.5 text-[13px] leading-snug font-semibold">{r.title}</div>
              <div className="mt-2 flex-1 space-y-1">{r.ev.map((e) => <div key={e} className="flex gap-1.5 text-[11.5px] text-muted"><Database className="mt-0.5 size-3 shrink-0" />{e}</div>)}</div>
              <Button size="xs" variant="subtle" className="mt-3 w-full" onClick={() => navigate('ads', r.id)}>{r.action}<ArrowRight /></Button>
            </div>
          ))}
        </div>
      </Card>

      <Card className="mt-4 overflow-hidden">
        <CardHeader title="Campaigns" desc={`${campaigns.length} campaigns`} />
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead><tr><th className={th}>Campaign</th><th className={th}>Status</th><th className={th}>Objective</th><th className={cn(th, 'text-right')}>Daily budget</th><th className={cn(th, 'text-right')}>Spend</th><th className={cn(th, 'text-right')}>Results</th><th className={cn(th, 'text-right')}>Cost / result</th><th className={th}>7-day trend</th></tr></thead>
            <tbody>
              {campaigns.map((c) => {
                const up = c.cprTrend.at(-1)! > c.cprTrend[0]
                return (
                  <tr key={c.id} className={cn(tr, 'cursor-pointer')} onClick={() => navigate('ads', c.id)}>
                    <td className={cn(td, 'font-medium')}>{c.name}</td>
                    <td className={td}><Badge tone={statusTone[c.status]} dot>{cap(c.status)}</Badge></td>
                    <td className={cn(td, 'text-muted')}>{c.objective}</td>
                    <td className={cn(td, 'tabular text-right')}>{fmtBDT(c.budget)}</td>
                    <td className={cn(td, 'tabular text-right')}>{fmtBDT(c.spend)}</td>
                    <td className={cn(td, 'tabular text-right')}>{fmtNum(c.results)}</td>
                    <td className={cn(td, 'tabular text-right font-medium')}>{c.results ? fmtBDT(cpr(c)) : '—'}</td>
                    <td className={td}>{c.status !== 'draft' && <Sparkline data={c.cprTrend} color={up ? 'var(--c-danger)' : 'var(--c-success)'} className="h-6 w-20" fill={false} />}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>
      {open && <CampaignDrawer id={open} onClose={() => navigate('ads')} />}
      {wizard && <CampaignWizard onClose={() => setWizard(false)} onSaved={(n) => toast({ title: 'Campaign saved as draft', body: `“${n}” — not submitted to Meta, no budget spent.` })} />}
    </div>
  )
}

function CampaignDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { campaigns, setCampaigns, products, toast } = useStore()
  const c = campaigns.find((x) => x.id === id)
  const [drafting, setDrafting] = useState(false)
  const [draft, setDraft] = useState<{ headline: string; text: string; budget: number } | null>(null)
  const [saved, setSaved] = useState(false)
  if (!c) return null
  const p = products.find((x) => x.id === c.productId)
  const trend = c.cprTrend.map((v, i) => ({ d: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i], v }))
  const prepare = async () => {
    setDrafting(true)
    await sleep(1200)
    setDraft({ headline: `${p?.name ?? 'Festive collection'} — now with COD`, text: 'Notun design, same trusted quality. Sara Bangladesh e home delivery, Cash on Delivery available. Inbox korun!', budget: c.budget })
    setDrafting(false)
  }
  return (
    <Drawer open onClose={onClose} width="max-w-2xl" title={c.name} subtitle={<span className="flex items-center gap-2"><Badge tone={statusTone[c.status]} dot>{cap(c.status)}</Badge>{c.objective} · {fmtBDT(c.budget)}/day</span>}
      footer={draft ? <><span className="mr-auto text-xs text-muted">Saved drafts are not sent to Meta.</span><Button onClick={() => setDraft(null)}>Discard</Button><Button variant="primary" icon={<FileEdit />} disabled={saved} onClick={() => { setCampaigns((cs) => [...cs, { ...c, id: uid('cm'), name: `${c.name} — Creative v2`, status: 'draft', spend: 0, results: 0, impressions: 0, reach: 0, clicks: 0, orders: 0, revenue: 0, budget: draft.budget }]); setSaved(true); toast({ title: 'Improvement saved as draft', body: 'Review and activate it manually in Meta Ads Manager.' }) }}>{saved ? 'Draft saved' : 'Save as draft'}</Button></> : <Button variant="primary" icon={<Sparkles />} loading={drafting} onClick={prepare} disabled={c.status === 'draft'}>Prepare improvement</Button>}>
      <div className="grid grid-cols-2 gap-px border-b border-line bg-line sm:grid-cols-4">
        {[['Spend', fmtBDT(c.spend)], ['Results', fmtNum(c.results)], ['Cost / result', c.results ? fmtBDT(cpr(c)) : '—'], ['ROAS', c.spend ? `${(c.revenue / c.spend).toFixed(1)}×` : '—'], ['Impressions', fmtCompact(c.impressions)], ['Reach', fmtCompact(c.reach)], ['CTR', c.impressions ? `${((c.clicks / c.impressions) * 100).toFixed(2)}%` : '—'], ['Orders', fmtNum(c.orders)]].map(([l, v]) => <div key={l} className="bg-surface px-5 py-3.5"><div className="text-[11px] text-muted">{l}</div><div className="tabular mt-0.5 text-[15px] font-semibold">{v}</div></div>)}
      </div>
      <div className="space-y-5 p-5">
        {c.status !== 'draft' && (
          <div>
            <div className="mb-2 text-[13px] font-semibold">Cost per result, last 7 days</div>
            <div className="h-40"><ResponsiveContainer><LineChart data={trend} margin={{ left: -8, right: 8 }}><CartesianGrid {...grid} /><XAxis dataKey="d" {...axis} /><YAxis {...axis} width={40} /><Tooltip content={<ChartTooltip format={(v) => fmtBDT(v)} names={{ v: 'Cost / result' }} />} /><Line dataKey="v" stroke="var(--c-primary)" strokeWidth={2} dot={{ r: 3 }} /></LineChart></ResponsiveContainer></div>
          </div>
        )}
        {p && <div className="flex items-center gap-3 rounded-ui border border-line p-3"><ProductThumb p={p} /><div className="text-[13px]"><div className="font-medium">{p.name}</div><div className="text-xs text-muted">Promoted product · {p.inquiries} inquiries</div></div></div>}
        {drafting && <div className="space-y-2 rounded-card border border-line p-4"><div className="skeleton h-4 w-1/2" /><div className="skeleton h-4 w-full" /><div className="skeleton h-4 w-3/4" /></div>}
        {draft && (
          <div className="animate-rise rounded-card border border-primary/30 p-4">
            <div className="mb-3 flex items-center gap-2"><Lightbulb className="size-4 text-primary" /><span className="text-[13px] font-semibold">Proposed improvement</span><AIBadge label="AI draft" /><Badge tone="warning">Not live</Badge></div>
            <div className="mb-3 space-y-1 text-xs text-muted"><div className="flex gap-1.5"><Database className="size-3" />Evidence: frequency 3.4, CTR down 0.4pt, cost per order +26%</div><div className="flex gap-1.5"><Sparkles className="size-3" />Suggestion: refresh creative and keep budget unchanged while testing</div></div>
            <div className="space-y-3">
              <Field label="Headline"><Input value={draft.headline} onChange={(e) => setDraft({ ...draft, headline: e.target.value })} /></Field>
              <Field label="Primary text"><Textarea value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} rows={3} /></Field>
              <Field label="Daily budget (৳)" hint="Unchanged by default. Budget changes always require your manual action."><Input type="number" value={draft.budget} onChange={(e) => setDraft({ ...draft, budget: Number(e.target.value) })} /></Field>
            </div>
          </div>
        )}
        <DemoNote><ShieldCheck className="mr-1 inline size-3" />NexOps analyses campaigns read-only. It cannot spend money, publish ads or change budgets on your behalf.</DemoNote>
      </div>
    </Drawer>
  )
}

const CSTEPS = ['Objective', 'Product', 'Audience', 'Budget', 'Creative', 'Review']
function CampaignWizard({ onClose, onSaved }: { onClose: () => void; onSaved: (name: string) => void }) {
  const { products, setCampaigns } = useStore()
  const [step, setStep] = useState(0)
  const [d, setD] = useState({ objective: 'Messages' as Campaign['objective'], productId: 'p1', loc: 'Dhaka, Chattogram', age: '18–40', gender: 'All', interests: 'Fashion, Online shopping', budget: 800, days: 7, headline: '', text: '', name: '' })
  const p = products.find((x) => x.id === d.productId)!
  const objectives: { v: Campaign['objective']; l: string; desc: string; icon: React.ReactNode }[] = [
    { v: 'Messages', l: 'Messages', desc: 'Start Messenger conversations', icon: <MessageSquare /> },
    { v: 'Sales', l: 'Sales', desc: 'Drive website purchases', icon: <ShoppingCart /> },
    { v: 'Traffic', l: 'Traffic', desc: 'Send people to your store', icon: <Globe /> },
    { v: 'Engagement', l: 'Engagement', desc: 'Likes, comments, shares', icon: <Heart /> },
    { v: 'Awareness', l: 'Awareness', desc: 'Reach more people', icon: <Megaphone /> },
  ]
  const save = () => {
    const name = d.name || `${p.name} — ${d.objective}`
    setCampaigns((cs) => [...cs, { id: uid('cm'), name, status: 'draft', objective: d.objective, budget: d.budget, spend: 0, results: 0, impressions: 0, reach: 0, clicks: 0, orders: 0, revenue: 0, cprTrend: [0, 0, 0, 0, 0, 0, 0], productId: d.productId }])
    onSaved(name)
    onClose()
  }
  return (
    <Modal open onClose={onClose} size="lg" title="New campaign draft" desc={<Stepper steps={[...CSTEPS, 'Save']} current={step} className="mt-3" />}
      footer={<>{step > 0 && <Button onClick={() => setStep((s) => s - 1)}>Back</Button>}{step < 5 ? <Button variant="primary" onClick={() => setStep((s) => s + 1)}>Continue<ArrowRight /></Button> : <Button variant="primary" icon={<Check />} onClick={save}>Save draft</Button>}</>}>
      <div className="min-h-[280px]">
        {step === 0 && <div className="grid gap-2 sm:grid-cols-2">{objectives.map((o) => <button key={o.v} onClick={() => setD({ ...d, objective: o.v })} className={cn('flex cursor-pointer items-start gap-3 rounded-ui border p-3 text-left [&_svg]:size-4', d.objective === o.v ? 'border-primary bg-primary-subtle/50 ring-1 ring-primary' : 'border-line hover:border-line-strong')}><span className={d.objective === o.v ? 'text-primary' : 'text-muted'}>{o.icon}</span><span><span className="block text-[13px] font-medium">{o.l}</span><span className="block text-xs text-muted">{o.desc}</span></span></button>)}</div>}
        {step === 1 && <div className="grid gap-2 sm:grid-cols-2">{products.filter((x) => x.status === 'active').slice(0, 8).map((x) => <button key={x.id} onClick={() => setD({ ...d, productId: x.id })} className={cn('flex cursor-pointer items-center gap-3 rounded-ui border p-2.5 text-left', d.productId === x.id ? 'border-primary ring-1 ring-primary' : 'border-line')}><ProductThumb p={x} size="sm" /><span className="min-w-0 flex-1 truncate text-[13px]">{x.name}</span>{d.productId === x.id && <Check className="size-4 text-primary" />}</button>)}</div>}
        {step === 2 && <div className="grid gap-3 sm:grid-cols-2"><Field label="Locations"><Input value={d.loc} onChange={(e) => setD({ ...d, loc: e.target.value })} /></Field><Field label="Age range"><Select value={d.age} onChange={(e) => setD({ ...d, age: e.target.value })}>{['18–40', '18–24', '25–34', '35–54'].map((a) => <option key={a}>{a}</option>)}</Select></Field><Field label="Gender"><Segmented value={d.gender} onChange={(v) => setD({ ...d, gender: v })} options={[{ value: 'All', label: 'All' }, { value: 'Women', label: 'Women' }, { value: 'Men', label: 'Men' }]} /></Field><Field label="Interests"><Input value={d.interests} onChange={(e) => setD({ ...d, interests: e.target.value })} /></Field><div className="rounded-ui bg-surface-2 p-3 text-xs text-muted sm:col-span-2"><Target className="mr-1 inline size-3.5" />Estimated audience size: 1.2M – 1.6M (illustrative)</div></div>}
        {step === 3 && <div className="grid gap-3 sm:grid-cols-2"><Field label="Daily budget (৳)" hint="Minimum ৳150"><Input type="number" value={d.budget} onChange={(e) => setD({ ...d, budget: Number(e.target.value) })} error={d.budget < 150} /></Field><Field label="Duration (days)"><Input type="number" value={d.days} onChange={(e) => setD({ ...d, days: Number(e.target.value) })} /></Field><div className="rounded-ui bg-surface-2 p-3 text-[13px] sm:col-span-2">Total planned: <span className="tabular font-semibold">{fmtBDT(d.budget * d.days)}</span><div className="mt-1 text-xs text-muted">This is a plan only. No money will be spent from this prototype.</div></div></div>}
        {step === 4 && <div className="grid gap-4 md:grid-cols-[1fr_220px]"><div className="space-y-3"><Field label="Headline"><Input value={d.headline} onChange={(e) => setD({ ...d, headline: e.target.value })} placeholder={`${p.name} — order on Messenger`} /></Field><Field label="Primary text"><Textarea value={d.text} onChange={(e) => setD({ ...d, text: e.target.value })} rows={4} placeholder="Describe your offer" /></Field><Button size="sm" variant="subtle" icon={<Sparkles />} onClick={() => setD({ ...d, headline: `${p.name} — COD available`, text: `${p.name} ekhon available! Sara Bangladesh e delivery, Cash on Delivery. Inbox e message din.` })}>Suggest with AI</Button></div><div className="overflow-hidden rounded-ui border border-line"><ProductThumb p={p} size="xl" className="!rounded-none" /><div className="p-2.5 text-xs"><div className="font-semibold">{d.headline || 'Headline'}</div><div className="mt-0.5 line-clamp-3 text-muted">{d.text || 'Primary text'}</div></div></div></div>}
        {step === 5 && <div className="space-y-3"><Field label="Campaign name"><Input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder={`${p.name} — ${d.objective}`} /></Field><dl className="grid grid-cols-2 gap-2 text-[13px]">{[['Objective', d.objective], ['Product', p.name], ['Audience', `${d.loc} · ${d.age} · ${d.gender}`], ['Budget', `${fmtBDT(d.budget)}/day × ${d.days} days`]].map(([l, v]) => <div key={l} className="rounded-ui bg-surface-2 p-2.5"><dt className="text-[11px] text-muted">{l}</dt><dd className="font-medium">{v}</dd></div>)}</dl><DemoNote><ShieldCheck className="mr-1 inline size-3" />Saving creates a draft inside NexOps only. It is not submitted to Meta and will not be activated.</DemoNote></div>}
      </div>
    </Modal>
  )
}
