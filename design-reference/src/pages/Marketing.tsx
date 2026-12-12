import { useEffect, useMemo, useState } from 'react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Sparkles, Wand2, Scissors, RefreshCw, Copy, Save, CalendarClock, ThumbsUp, MessageCircle, Share2, Heart, Send, Bookmark, MoreHorizontal, Globe2, ChevronLeft, ChevronRight, Plus, TrendingUp, Flame, Database, Info, CalendarDays, ArrowRight, AlertTriangle, Layers } from 'lucide-react'
import { useStore } from '../store'
import { AIBadge, Badge, Button, Card, CardHeader, Field, Input, Menu, MenuItem, Modal, PageHeader, ProductThumb, Segmented, Select, Tabs, Textarea, Toggle, Trend, DemoNote } from '../components/ui'
import { ChartTooltip, axis, grid } from '../components/charts'
import { FacebookMark, InstagramMark } from '../components/brand'
import { productPrice, productStock, type Post, type PostStatus, type Product } from '../data/mock'
import { cn, fmtBDT, sleep, uid, NOW } from '../lib/utils'
import hero from '../assets/store-hero.jpg'

const engagement = Array.from({ length: 14 }, (_, i) => ({ d: `D${i + 1}`, reach: Math.round(4200 + i * 310 + Math.sin(i) * 900), eng: Math.round(380 + i * 22 + Math.cos(i) * 80) }))

type Lang = 'Banglish' | 'Bangla' | 'English'
type ToneOpt = 'Friendly' | 'Premium' | 'Urgent' | 'Playful'
function makeCaption(p: Product, lang: Lang, tone: ToneOpt, cta: string, tags: boolean, v = 0) {
  const price = fmtBDT(productPrice(p))
  const off = p.discountPrice ? ` (regular ${fmtBDT(p.price)})` : ''
  const lines: Record<Lang, string[]> = {
    Banglish: [
      `${tone === 'Urgent' ? 'Last few pieces! ' : ''}${p.name} ekhon available. ${tone === 'Premium' ? 'Handcrafted detail, premium finish.' : tone === 'Playful' ? 'Eid er look ready to? Ekdom perfect pick!' : 'Comfortable, stylish ar everyday wear er jonno perfect.'}\n\nPrice: ${price}${off}\nDhaka te delivery ৳70 · Cash on Delivery available\n\n${cta} — inbox e "${p.name.split(' ')[0]}" likhe message din!`,
      `Notun collection e ashche ${p.name}! ${tone === 'Urgent' ? 'Stock shesh hoye jacche.' : 'Limited stock.'}\n\nMatro ${price}${off} · Sara Bangladesh e home delivery.\n\n${cta}: comment ba inbox korun.`,
      `${p.name} — ${tone === 'Premium' ? 'quality ja chokhe pore.' : 'shobar favourite!'}\n\n${price} · COD available\n\n${cta}`,
    ],
    Bangla: [
      `${p.name} — ${tone === 'Premium' ? 'যত্নে তৈরি, প্রিমিয়াম ফিনিশ।' : 'আরামদায়ক ও স্টাইলিশ, প্রতিদিনের জন্য।'}\n\nমূল্য: ${price}${off}\nঢাকায় ডেলিভারি ৳৭০ · ক্যাশ অন ডেলিভারি\n\nঅর্ডার করতে ইনবক্সে মেসেজ করুন!`,
      `নতুন এসেছে ${p.name}! সীমিত স্টক।\n\nমাত্র ${price} · সারা দেশে হোম ডেলিভারি।\n\nএখনই অর্ডার করুন।`,
    ],
    English: [
      `${tone === 'Urgent' ? 'Almost gone — ' : ''}Meet the ${p.name}. ${tone === 'Premium' ? 'Crafted with care, finished beautifully.' : tone === 'Playful' ? 'Your new favourite, no notes.' : 'Easy, breathable and made for everyday.'}\n\nNow ${price}${off}\nDelivery across Bangladesh · Cash on Delivery\n\nSend us a message to order.`,
      `New in: ${p.name}. Limited quantities available.\n\n${price} · Nationwide delivery.\n\nMessage us to order.`,
    ],
  }
  const tagStr = tags ? `\n\n#DhakaThreads #${p.category.replace(/[^a-z]/gi, '')} #MadeInBangladesh #OnlineShoppingBD` : ''
  return lines[lang][v % lines[lang].length] + tagStr
}
const shorten = (s: string) => s.split('\n\n').slice(0, 2).join('\n\n')
const today = (() => { const d = NOW; return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` })()
const plusDays = (n: number) => { const d = new Date(NOW); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const dateLabel = (iso: string) => new Date(iso + 'T00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
const PlatformIcon = ({ c, className = 'size-3.5' }: { c: Post['channel']; className?: string }) => (c === 'facebook' ? <FacebookMark className={className} /> : <InstagramMark className={className} />)

export function MarketingPage() {
  const { param, posts, products, navigate } = useStore()
  const [tab, setTab] = useState<'home' | 'create' | 'trends'>(param === 'create' ? 'create' : param === 'trends' ? 'trends' : 'home')
  const [seedProduct, setSeedProduct] = useState<string>()
  useEffect(() => { if (param === 'create') setTab('create') }, [param])
  const upcoming = posts.filter((p) => p.status === 'scheduled' && p.date >= today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4)
  const opp = [...products].filter((p) => p.status === 'active').sort((a, b) => b.inquiries / b.sold - a.inquiries / a.sold).slice(0, 3)
  const startCreate = (pid?: string) => { setSeedProduct(pid); setTab('create') }
  return (
    <div>
      <PageHeader title="Marketing Studio" desc="Plan, write and schedule content with AI — you approve everything before it goes out." actions={<><Button size="sm" icon={<CalendarDays />} onClick={() => navigate('calendar')}>Calendar</Button><Button size="sm" variant="primary" icon={<Sparkles />} onClick={() => startCreate()}>Create post</Button></>} />
      <Tabs value={tab} onChange={setTab} className="mb-5" options={[{ value: 'home', label: 'Overview' }, { value: 'create', label: 'AI Post Creator' }, { value: 'trends', label: 'Trend Intelligence' }]} />
      {tab === 'home' && (
        <div className="grid gap-4 xl:grid-cols-3">
          <Card className="relative overflow-hidden xl:col-span-2">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-primary-subtle/60 to-transparent" />
            <CardHeader className="relative" icon={<Sparkles className="text-primary" />} title="Recommended content today" desc="Based on your products, stock and inbox demand" action={<AIBadge />} />
            <div className="relative grid gap-3 px-5 pb-5 md:grid-cols-3">
              {[
                { p: products[6], why: 'Discount live · 174 inquiries', time: 'Tonight 8:30 PM', type: 'Offer post' },
                { p: products[0], why: 'Inquiries +38% this week', time: 'Tomorrow 7:00 PM', type: 'Restock reel' },
                { p: products[3], why: 'High interest, price questions', time: 'Fri 9:00 PM', type: 'Story / carousel' },
              ].map((r) => (
                <div key={r.p.id} className="flex flex-col rounded-card border border-line bg-surface p-3">
                  <div className="flex items-center gap-2.5"><ProductThumb p={r.p} /><div className="min-w-0"><div className="truncate text-[13px] font-medium">{r.p.name}</div><div className="text-[11px] text-muted">{r.type}</div></div></div>
                  <div className="mt-3 space-y-1 text-xs"><div className="flex items-center gap-1.5 text-muted"><Database className="size-3" />{r.why}</div><div className="flex items-center gap-1.5 text-muted"><CalendarClock className="size-3" />Suggested: {r.time}</div></div>
                  <Button size="xs" variant="subtle" className="mt-3 w-full" onClick={() => startCreate(r.p.id)}>Draft with AI<ArrowRight /></Button>
                </div>
              ))}
            </div>
          </Card>
          <Card>
            <CardHeader title="Scheduled posts" action={<Button size="xs" variant="ghost" onClick={() => navigate('calendar')}>Calendar<ChevronRight /></Button>} />
            <ul className="px-3 pb-3">
              {upcoming.map((p) => (
                <li key={p.id} className="flex items-center gap-3 rounded-ui px-2 py-2"><PlatformIcon c={p.channel} className="size-4" /><div className="min-w-0 flex-1"><div className="truncate text-[13px] font-medium">{p.title}</div><div className="text-[11px] text-muted">{dateLabel(p.date)} · {p.time}</div></div><Badge tone="info">Scheduled</Badge></li>
              ))}
              {upcoming.length === 0 && <li className="px-2 py-6 text-center text-xs text-muted">Nothing scheduled yet.</li>}
            </ul>
          </Card>
          <Card className="xl:col-span-2">
            <CardHeader title="Recent engagement" desc="Reach and engagements, last 14 days (demo)" action={<div className="flex items-center gap-3 text-xs"><span>Reach <Trend value={14.2} /></span><span>Engagement <Trend value={6.8} /></span></div>} />
            <div className="h-56 px-2 pb-3">
              <ResponsiveContainer>
                <AreaChart data={engagement} margin={{ left: 0, right: 12 }}>
                  <defs><linearGradient id="reach" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--c-primary)" stopOpacity={0.2} /><stop offset="1" stopColor="var(--c-primary)" stopOpacity={0} /></linearGradient></defs>
                  <CartesianGrid {...grid} /><XAxis dataKey="d" {...axis} /><YAxis {...axis} width={40} />
                  <Tooltip content={<ChartTooltip names={{ reach: 'Reach', eng: 'Engagements' }} />} />
                  <Area dataKey="reach" stroke="var(--c-primary)" fill="url(#reach)" strokeWidth={2} />
                  <Area dataKey="eng" stroke="#22B8CF" fill="none" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </Card>
          <Card>
            <CardHeader title="Promotion opportunities" desc="High inquiries, room to convert" />
            <ul className="px-3 pb-3">
              {opp.map((p) => (
                <li key={p.id}><button onClick={() => startCreate(p.id)} className="flex w-full cursor-pointer items-center gap-3 rounded-ui px-2 py-2 text-left hover:bg-surface-2"><ProductThumb p={p} size="sm" /><div className="min-w-0 flex-1"><div className="truncate text-[13px] font-medium">{p.name}</div><div className="text-[11px] text-muted">{p.inquiries} inquiries · {p.sold} sold</div></div><ChevronRight className="size-4 text-subtle" /></button></li>
              ))}
            </ul>
          </Card>
        </div>
      )}
      {tab === 'create' && <PostCreator seed={seedProduct} />}
      {tab === 'trends' && <Trends onCreate={startCreate} />}
    </div>
  )
}

function PostCreator({ seed }: { seed?: string }) {
  const { products, setPosts, toast, navigate } = useStore()
  const live = products.filter((p) => p.status === 'active')
  const [pid, setPid] = useState(seed ?? 'p7')
  const [platform, setPlatform] = useState<Post['channel']>('facebook')
  const [objective, setObjective] = useState('Drive messages')
  const [lang, setLang] = useState<Lang>('Banglish')
  const [tone, setTone] = useState<ToneOpt>('Friendly')
  const [cta, setCta] = useState('Order korte')
  const [tags, setTags] = useState(true)
  const [caption, setCaption] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [variant, setVariant] = useState(0)
  const [variations, setVariations] = useState<string[] | null>(null)
  const [schedule, setSchedule] = useState(false)
  const [saved, setSaved] = useState(false)
  const p = products.find((x) => x.id === pid)!
  const run = async (label: string, fn: () => string) => { setBusy(label); await sleep(900); setCaption(fn()); setBusy(null); setSaved(false) }
  const saveDraft = () => {
    setPosts((ps) => [...ps, { id: uid('po'), title: `${p.name.split(' ').slice(0, 3).join(' ')} post`, caption, productId: p.id, channel: platform, status: 'draft', date: plusDays(1), time: '20:00' }])
    setSaved(true)
    toast({ title: 'Draft saved', body: 'Find it in the Content Calendar.' })
  }
  return (
    <div className="grid gap-4 xl:grid-cols-[320px_1fr_360px]">
      <Card className="h-fit p-5">
        <div className="mb-4 text-sm font-semibold">Post brief</div>
        <div className="space-y-3.5">
          <Field label="Product"><Select value={pid} onChange={(e) => setPid(e.target.value)}>{live.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
          <div className="flex items-center gap-2.5 rounded-ui bg-surface-2/60 p-2.5"><ProductThumb p={p} size="sm" /><div className="text-xs"><div className="font-medium">{fmtBDT(productPrice(p))}</div><div className="text-muted">{productStock(p)} in stock · {p.inquiries} inquiries</div></div></div>
          <Field label="Platform"><Segmented value={platform} onChange={setPlatform} className="flex w-full [&>button]:flex-1 [&>button]:justify-center" options={[{ value: 'facebook', label: <><FacebookMark className="size-3.5" />Facebook</> }, { value: 'instagram', label: <><InstagramMark className="size-3.5" />Instagram</> }]} /></Field>
          <Field label="Campaign objective"><Select value={objective} onChange={(e) => setObjective(e.target.value)}>{['Drive messages', 'Website sales', 'Awareness', 'Engagement'].map((o) => <option key={o}>{o}</option>)}</Select></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Language"><Select value={lang} onChange={(e) => setLang(e.target.value as Lang)}><option>Banglish</option><option>Bangla</option><option>English</option></Select></Field>
            <Field label="Brand tone"><Select value={tone} onChange={(e) => setTone(e.target.value as ToneOpt)}>{['Friendly', 'Premium', 'Urgent', 'Playful'].map((t) => <option key={t}>{t}</option>)}</Select></Field>
          </div>
          <Field label="Call to action"><Input value={cta} onChange={(e) => setCta(e.target.value)} /></Field>
          <div className="flex items-center justify-between text-[13px]"><span>Include hashtags</span><Toggle checked={tags} onChange={setTags} label="Include hashtags" /></div>
          <Button variant="primary" className="w-full" icon={<Sparkles />} loading={busy === 'gen'} onClick={() => { setVariations(null); run('gen', () => makeCaption(p, lang, tone, cta, tags, 0)) }}>Generate caption</Button>
        </div>
      </Card>
      <Card className="flex min-h-[480px] flex-col p-5">
        <div className="mb-3 flex items-center gap-2"><span className="text-sm font-semibold">Caption</span>{caption && <AIBadge label="AI draft · review before posting" />}</div>
        {!caption && !busy && <div className="grid flex-1 place-items-center rounded-card border border-dashed border-line-strong py-16 text-center"><div><Wand2 className="mx-auto size-6 text-subtle" /><div className="mt-2 text-[13px] font-medium">Fill in the brief and generate</div><p className="mt-1 text-xs text-muted">AI writes a caption using your product details and tone.</p></div></div>}
        {busy && !caption && <div className="space-y-2 py-4"><div className="skeleton h-4 w-3/4" /><div className="skeleton h-4 w-full" /><div className="skeleton h-4 w-5/6" /><div className="skeleton h-4 w-1/2" /></div>}
        {caption && (
          <>
            <Textarea value={caption} onChange={(e) => { setCaption(e.target.value); setSaved(false) }} className={cn('min-h-[220px] flex-1 text-[13.5px] transition-opacity', busy && 'opacity-50')} aria-label="Caption" />
            <div className="mt-1 text-right text-[11px] text-subtle">{caption.length} characters</div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <Button size="sm" icon={<RefreshCw />} loading={busy === 'rw'} onClick={() => { const v = variant + 1; setVariant(v); run('rw', () => makeCaption(p, lang, tone, cta, tags, v)) }}>Rewrite</Button>
              <Button size="sm" icon={<Scissors />} loading={busy === 'sh'} onClick={() => run('sh', () => shorten(caption))}>Shorten</Button>
              <Menu align="left" trigger={({ toggle }) => <Button size="sm" icon={<Wand2 />} onClick={toggle}>Change tone</Button>}>
                {(close) => (['Friendly', 'Premium', 'Urgent', 'Playful'] as ToneOpt[]).map((t) => <MenuItem key={t} active={tone === t} onClick={() => { close(); setTone(t); run('tone', () => makeCaption(p, lang, t, cta, tags, variant)) }}>{t}</MenuItem>)}
              </Menu>
              <Button size="sm" icon={<Layers />} loading={busy === 'var'} onClick={async () => { setBusy('var'); await sleep(1000); setVariations([0, 1, 2].map((i) => makeCaption(p, (['Banglish', 'English', 'Bangla'] as Lang[])[i], tone, cta, tags, i + 1))); setBusy(null) }}>Create variations</Button>
              <Button size="sm" variant="ghost" icon={<Copy />} onClick={() => { navigator.clipboard?.writeText(caption); toast({ title: 'Caption copied' }) }}>Copy</Button>
            </div>
            {variations && (
              <div className="mt-4 grid gap-2 md:grid-cols-3">
                {variations.map((v, i) => <button key={i} onClick={() => { setCaption(v); setVariations(null) }} className="cursor-pointer rounded-ui border border-line p-2.5 text-left text-[11.5px] whitespace-pre-line text-muted hover:border-primary hover:text-fg"><span className="mb-1 block font-medium text-fg">Variation {i + 1}</span>{v.slice(0, 140)}…</button>)}
              </div>
            )}
            <div className="mt-auto flex gap-2 border-t border-line pt-4">
              <Button icon={<Save />} onClick={saveDraft} disabled={saved}>{saved ? 'Draft saved' : 'Save draft'}</Button>
              <Button variant="primary" icon={<CalendarClock />} onClick={() => setSchedule(true)}>Schedule</Button>
              <span className="flex-1" />
              <Button variant="ghost" size="sm" onClick={() => navigate('calendar')}>Calendar →</Button>
            </div>
          </>
        )}
      </Card>
      <div>
        <div className="mb-2 flex items-center justify-between px-1"><span className="text-xs font-medium text-muted">Live preview</span><Badge>{platform === 'facebook' ? 'Facebook feed' : 'Instagram feed'}</Badge></div>
        <PostPreview platform={platform} caption={caption || 'Your caption will appear here…'} p={p} />
        <DemoNote className="mt-3">Preview only. NexOps never publishes to Facebook or Instagram without explicit approval — and this prototype does not publish at all.</DemoNote>
      </div>
      {schedule && <ScheduleDialog onClose={() => setSchedule(false)} initial={{ title: `${p.name.split(' ').slice(0, 3).join(' ')} post`, caption, productId: p.id, channel: platform }} />}
    </div>
  )
}

function PostPreview({ platform, caption, p }: { platform: Post['channel']; caption: string; p: Product }) {
  const img = p.id === 'p1' ? <img src={hero} alt={p.name} className="aspect-square w-full object-cover object-[65%_center]" /> : <ProductThumb p={p} size="xl" className="!rounded-none" />
  if (platform === 'instagram')
    return (
      <div className="overflow-hidden rounded-card border border-line bg-white text-neutral-900" style={{ colorScheme: 'light' }}>
        <div className="flex items-center gap-2.5 px-3 py-2.5"><span className="rounded-full bg-gradient-to-tr from-amber-400 via-pink-500 to-purple-600 p-[2px]"><span className="grid size-7 place-items-center rounded-full border-2 border-white bg-neutral-900 text-[9px] font-bold text-white">DT</span></span><span className="flex-1 text-[13px] font-semibold">dhakathreads</span><MoreHorizontal className="size-4" /></div>
        {img}
        <div className="flex items-center gap-3.5 px-3 pt-2.5"><Heart className="size-5" /><MessageCircle className="size-5" /><Send className="size-5" /><span className="flex-1" /><Bookmark className="size-5" /></div>
        <div className="px-3 pt-1.5 text-[12.5px] font-semibold">1,284 likes</div>
        <div className="max-h-40 overflow-y-auto px-3 pt-1 pb-3 text-[12.5px] whitespace-pre-line"><span className="font-semibold">dhakathreads </span>{caption}</div>
      </div>
    )
  return (
    <div className="overflow-hidden rounded-card border border-line bg-white text-neutral-900" style={{ colorScheme: 'light' }}>
      <div className="flex items-center gap-2.5 px-3.5 py-3"><span className="grid size-9 place-items-center rounded-full bg-[#3B3F9E] text-[11px] font-bold text-white">DT</span><div className="flex-1"><div className="text-[13px] font-semibold">Dhaka Threads</div><div className="flex items-center gap-1 text-[11px] text-neutral-500">Just now · <Globe2 className="size-3" /></div></div><MoreHorizontal className="size-4 text-neutral-500" /></div>
      <div className="max-h-48 overflow-y-auto px-3.5 pb-3 text-[13px] leading-relaxed whitespace-pre-line">{caption}</div>
      {img}
      <div className="flex justify-between px-3.5 py-2 text-[11.5px] text-neutral-500"><span className="flex items-center gap-1"><ThumbsUp className="size-3 fill-[#1877F2] text-[#1877F2]" />842</span><span>96 comments · 31 shares</span></div>
      <div className="mx-3.5 flex border-t border-neutral-200 py-1 text-[12.5px] font-medium text-neutral-600">
        {([[ThumbsUp, 'Like'], [MessageCircle, 'Comment'], [Share2, 'Share']] as const).map(([Icon, l]) => <span key={l} className="flex flex-1 items-center justify-center gap-1.5 py-1.5"><Icon className="size-4" />{l}</span>)}
      </div>
    </div>
  )
}

export function ScheduleDialog({ onClose, initial, editId }: { onClose: () => void; initial?: Partial<Post>; editId?: string }) {
  const { setPosts, toast, posts } = useStore()
  const existing = posts.find((p) => p.id === editId)
  const [title, setTitle] = useState(existing?.title ?? initial?.title ?? '')
  const [date, setDate] = useState(existing?.date ?? initial?.date ?? plusDays(1))
  const [time, setTime] = useState(existing?.time ?? '20:00')
  const [channel, setChannel] = useState<Post['channel']>(existing?.channel ?? initial?.channel ?? 'facebook')
  const [asDraft, setAsDraft] = useState(existing?.status === 'draft')
  const published = existing?.status === 'published'
  const past = date < today
  const save = () => {
    const status: PostStatus = asDraft ? 'draft' : 'scheduled'
    if (existing) setPosts((ps) => ps.map((p) => (p.id === existing.id ? { ...p, title, date, time, channel, status } : p)))
    else setPosts((ps) => [...ps, { id: uid('po'), title: title || 'Untitled post', caption: initial?.caption ?? '', productId: initial?.productId, channel, status, date, time }])
    toast({ title: asDraft ? 'Saved as draft' : 'Post scheduled', body: `${dateLabel(date)} at ${time} on ${channel === 'facebook' ? 'Facebook' : 'Instagram'} — simulated, nothing will be published.` })
    onClose()
  }
  return (
    <Modal open onClose={onClose} size="sm" title={published ? 'Published post' : existing ? 'Edit post' : 'Schedule post'} desc={existing?.status === 'failed' ? 'This post failed to publish (simulated). Pick a new time to retry.' : undefined}
      footer={published ? <Button onClick={onClose}>Close</Button> : <>{existing && <Button variant="ghost" className="mr-auto text-danger" onClick={() => { setPosts((ps) => ps.filter((p) => p.id !== existing.id)); onClose(); toast({ title: 'Post removed' }) }}>Delete</Button>}<Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={past && !asDraft} onClick={save}>{asDraft ? 'Save draft' : existing?.status === 'failed' ? 'Reschedule' : 'Schedule'}</Button></>}>
      <div className="space-y-3.5">
        {existing?.caption && <div className="rounded-ui bg-surface-2 px-3 py-2 text-xs whitespace-pre-line text-muted">{existing.caption}</div>}
        <Field label="Title"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Internal name" disabled={published} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date" error={past && !asDraft && !published ? 'Pick today or a future date' : undefined}><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} disabled={published} /></Field>
          <Field label="Time"><Input type="time" value={time} onChange={(e) => setTime(e.target.value)} disabled={published} /></Field>
        </div>
        <Field label="Channel"><Segmented value={channel} onChange={(v) => !published && setChannel(v)} className="flex w-full [&>button]:flex-1 [&>button]:justify-center" options={[{ value: 'facebook', label: <><FacebookMark className="size-3.5" />Facebook</> }, { value: 'instagram', label: <><InstagramMark className="size-3.5" />Instagram</> }]} /></Field>
        {!published && <div className="flex items-center justify-between text-[13px]"><span>Keep as draft</span><Toggle checked={asDraft} onChange={setAsDraft} label="Keep as draft" /></div>}
        <div className="flex items-start gap-2 rounded-ui bg-info-subtle px-3 py-2 text-xs text-info"><Info className="mt-px size-3.5 shrink-0" />Suggested best time for your audience: 8:00–10:00 PM.</div>
      </div>
    </Modal>
  )
}

function Trends({ onCreate }: { onCreate: (pid?: string) => void }) {
  const { products } = useStore()
  const internal = [...products].sort((a, b) => b.inquiries - a.inquiries).slice(0, 5)
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Internal demand trends" desc="From your own orders and inbox" action={<Badge tone="success"><Database className="size-3" />Your data</Badge>} />
          <ul className="px-5 pb-5">
            {internal.map((p, i) => (
              <li key={p.id} className="flex items-center gap-3 border-t border-line py-2.5 first:border-0">
                <ProductThumb p={p} size="sm" /><div className="min-w-0 flex-1"><div className="truncate text-[13px] font-medium">{p.name}</div><div className="text-[11px] text-muted">{p.inquiries} inquiries · {p.sold} sold</div></div>
                <Trend value={[38, 22, 15, 9, -4][i]} />
                <Button size="xs" variant="ghost" onClick={() => onCreate(p.id)}>Promote</Button>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title="Rising customer inquiries" desc="Phrases customers used this week" action={<Badge tone="success"><Database className="size-3" />Your data</Badge>} />
          <div className="flex flex-wrap gap-2 px-5 pb-5">
            {([['price koto', 212], ['COD available?', 88], ['black L size', 64], ['Eid collection', 41], ['combo offer', 37], ['jamdani teal', 23], ['Chattogram delivery', 19], ['exchange', 15]] as const).map(([t, n]) => <span key={t} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-[12.5px]">{t}<span className="tabular text-[11px] text-muted">{n}</span></span>)}
          </div>
        </Card>
      </div>
      <Card>
        <CardHeader title="Seasonal opportunities & category trends" desc="Illustrative external context — not measured from your store" action={<Badge tone="warning"><AlertTriangle className="size-3" />Illustrative</Badge>} />
        <div className="grid gap-3 px-5 pb-5 md:grid-cols-3">
          {[
            { icon: <Flame />, t: 'Winter wear demand', d: 'Searches for jackets and shawls typically rise from mid-November in Bangladesh.', cta: 'p5' },
            { icon: <TrendingUp />, t: 'Wedding season', d: 'Sarees and festive panjabis usually see higher interest December–February.', cta: 'p4' },
            { icon: <Sparkles />, t: 'Pohela Falgun', d: 'Yellow and floral palettes are traditionally popular in mid-February.', cta: 'p7' },
          ].map((s) => (
            <div key={s.t} className="rounded-card border border-line p-4">
              <span className="grid size-8 place-items-center rounded-lg bg-warning-subtle text-warning [&_svg]:size-4">{s.icon}</span>
              <div className="mt-3 text-[13px] font-semibold">{s.t}</div>
              <p className="mt-1 text-xs text-muted">{s.d}</p>
              <Button size="xs" variant="subtle" className="mt-3" onClick={() => onCreate(s.cta)}>Create content<ArrowRight /></Button>
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}

/* ---------------- Content Calendar ---------------- */
export function CalendarPage() {
  const { posts, setPosts, toast, navigate } = useStore()
  const [view, setView] = useState<'month' | 'week'>('month')
  const [cursor, setCursor] = useState(() => new Date(NOW.getFullYear(), NOW.getMonth(), 1))
  const [weekStart, setWeekStart] = useState(() => { const d = new Date(NOW); d.setDate(d.getDate() - d.getDay()); return d })
  const [edit, setEdit] = useState<{ id?: string; date?: string } | null>(null)
  const [drag, setDrag] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | PostStatus>('all')

  const days = useMemo(() => {
    if (view === 'week') return Array.from({ length: 7 }, (_, i) => { const d = new Date(weekStart); d.setDate(d.getDate() + i); return d })
    const start = new Date(cursor); start.setDate(1 - start.getDay())
    return Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d })
  }, [view, cursor, weekStart])
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const drop = (date: string) => {
    if (!drag) return
    const p = posts.find((x) => x.id === drag)!
    setDrag(null); setOver(null)
    if (p.status === 'published') return toast({ title: 'Published posts can’t be moved', tone: 'error' })
    if (date < today) return toast({ title: 'Can’t schedule in the past', body: 'Drop the post on today or a future day.', tone: 'error' })
    setPosts((ps) => ps.map((x) => (x.id === p.id ? { ...x, date, status: x.status === 'failed' ? 'scheduled' : x.status } : x)))
    toast({ title: `Moved “${p.title}”`, body: dateLabel(date) })
  }
  const shown = posts.filter((p) => filter === 'all' || p.status === filter)
  const nav = (d: number) => (view === 'month' ? setCursor((c) => new Date(c.getFullYear(), c.getMonth() + d, 1)) : setWeekStart((w) => { const n = new Date(w); n.setDate(n.getDate() + d * 7); return n }))
  const counts = (s: PostStatus) => posts.filter((p) => p.status === s).length
  const chip = { scheduled: 'border-info/25 bg-info-subtle', draft: 'border-dashed border-line-strong bg-surface', published: 'border-success/25 bg-success-subtle', failed: 'border-danger/30 bg-danger-subtle' }

  return (
    <div>
      <PageHeader title="Content Calendar" desc="Drag posts between days to reschedule. Publishing is simulated." actions={<><Button size="sm" icon={<Sparkles />} onClick={() => navigate('marketing', 'create')}>AI post</Button><Button size="sm" variant="primary" icon={<Plus />} onClick={() => setEdit({ date: plusDays(1) })}>New post</Button></>} />
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <Button size="icon-sm" variant="ghost" aria-label="Previous" onClick={() => nav(-1)}><ChevronLeft /></Button>
          <Button size="icon-sm" variant="ghost" aria-label="Next" onClick={() => nav(1)}><ChevronRight /></Button>
          <div className="min-w-40 text-[15px] font-semibold">{view === 'month' ? cursor.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : `Week of ${weekStart.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`}</div>
          <Button size="xs" onClick={() => { setCursor(new Date(NOW.getFullYear(), NOW.getMonth(), 1)); const d = new Date(NOW); d.setDate(d.getDate() - d.getDay()); setWeekStart(d) }}>Today</Button>
          <span className="flex-1" />
          <Segmented value={filter} onChange={setFilter} size="sm" options={[{ value: 'all', label: 'All' }, { value: 'scheduled', label: 'Scheduled', count: counts('scheduled') }, { value: 'draft', label: 'Drafts', count: counts('draft') }, { value: 'published', label: 'Published', count: counts('published') }, { value: 'failed', label: 'Failed', count: counts('failed') }]} />
          <Segmented value={view} onChange={setView} size="sm" options={[{ value: 'month', label: 'Month' }, { value: 'week', label: 'Week' }]} />
        </div>
        <div className="overflow-x-auto">
          <div className="min-w-[760px]">
            <div className="grid grid-cols-7 border-b border-line bg-surface-2/60">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d} className="px-3 py-2 text-[11px] font-medium text-muted">{d}</div>)}</div>
            <div className="grid grid-cols-7">
              {days.map((d) => {
                const k = iso(d)
                const inMonth = view === 'week' || d.getMonth() === cursor.getMonth()
                const isToday = k === today
                const dayPosts = shown.filter((p) => p.date === k).sort((a, b) => a.time.localeCompare(b.time))
                return (
                  <div key={k} onDragOver={(e) => { e.preventDefault(); setOver(k) }} onDragLeave={() => setOver((o) => (o === k ? null : o))} onDrop={() => drop(k)}
                    className={cn('group relative border-r border-b border-line p-1.5 transition-colors [&:nth-child(7n)]:border-r-0', view === 'week' ? 'min-h-[420px]' : 'min-h-[116px]', !inMonth && 'bg-surface-2/40', over === k && 'bg-primary-subtle/60')}>
                    <div className="mb-1 flex items-center justify-between px-1">
                      <span className={cn('tabular grid size-6 place-items-center rounded-full text-xs', isToday ? 'bg-primary font-semibold text-white' : inMonth ? 'text-fg' : 'text-subtle')}>{d.getDate()}</span>
                      {k >= today && <button aria-label={`Add post on ${k}`} onClick={() => setEdit({ date: k })} className="cursor-pointer rounded p-0.5 text-subtle opacity-0 group-hover:opacity-100 hover:bg-surface-2 hover:text-fg focus:opacity-100"><Plus className="size-3.5" /></button>}
                    </div>
                    <div className="space-y-1">
                      {dayPosts.map((p) => (
                        <div key={p.id} role="button" tabIndex={0} draggable={p.status !== 'published'} onDragStart={() => setDrag(p.id)} onDragEnd={() => { setDrag(null); setOver(null) }} onClick={() => setEdit({ id: p.id })} onKeyDown={(e) => e.key === 'Enter' && setEdit({ id: p.id })}
                          className={cn('flex cursor-pointer items-center gap-1.5 rounded-md border px-1.5 py-1 text-[11px] transition hover:shadow-sm', p.status !== 'published' && 'active:cursor-grabbing', drag === p.id && 'opacity-40', chip[p.status])}>
                          <PlatformIcon c={p.channel} className="size-3 shrink-0" />
                          <span className="truncate font-medium">{p.title}</span>
                          <span className="ml-auto shrink-0 text-subtle">{p.time}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-4 border-t border-line px-4 py-2.5 text-[11.5px] text-muted">
          {(['scheduled', 'draft', 'published', 'failed'] as PostStatus[]).map((s) => <span key={s} className="flex items-center gap-1.5"><span className={cn('size-2.5 rounded-sm border', chip[s])} />{s[0].toUpperCase() + s.slice(1)}</span>)}
          <span className="flex-1" />
          {counts('failed') > 0 && <span className="flex items-center gap-1.5 text-danger"><AlertTriangle className="size-3.5" />{counts('failed')} failed — drag to a new day or open to reschedule</span>}
        </div>
      </Card>
      {edit && <ScheduleDialog onClose={() => setEdit(null)} editId={edit.id} initial={{ date: edit.date }} />}
    </div>
  )
}
