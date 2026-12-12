import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ArrowUp, Sparkles, Database, Lightbulb, ShieldCheck, Plus, MessageSquare, Clock, Package, Megaphone, Target, TrendingUp, Loader2, Check, Copy, ThumbsUp, ThumbsDown } from 'lucide-react'
import { useStore, type Route } from '../store'
import { AIBadge, Badge, Button, Card, Confirm, Trend } from '../components/ui'
import { ChartTooltip, axis, grid } from '../components/charts'
import { NexLogo } from '../components/brand'
import { orderTotal } from '../data/mock'
import { cn, fmtBDT, sleep, uid } from '../lib/utils'

type Rec = { title: string; evidence: string[]; confidence: 'High' | 'Medium' | 'Low'; explanation: string; action: string; cta: string; route: Route; param?: string }
type Answer = { text: string; stats?: { label: string; value: string; trend?: number }[]; chart?: { name: string; a: number; b?: number }[]; chartLabel?: [string, string?]; recs?: Rec[] }
type Turn = { id: string; q: string; a?: Answer }

const suggestions = [
  { icon: <TrendingUp />, q: "Summarize today's sales." },
  { icon: <Package />, q: 'Which products should I restock?' },
  { icon: <Clock />, q: 'Analyze my pending orders.' },
  { icon: <Megaphone />, q: 'What should I post on Facebook today?' },
  { icon: <Target />, q: 'Suggest ways to improve my advertising performance.' },
  { icon: <MessageSquare />, q: 'Which products receive the most inquiries but have low conversions?' },
]
const history = ['Weekly sales recap', 'Eid stock planning', 'Courier cost comparison', 'Panjabi campaign review']

export default function AssistantPage() {
  const { param, products, orders, navigate, toast } = useStore()
  const [turns, setTurns] = useState<Turn[]>([])
  const [input, setInput] = useState('')
  const [thinking, setThinking] = useState<string | null>(null)
  const [approve, setApprove] = useState<Rec | null>(null)
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (param) ask(decodeURIComponent(param))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [turns, thinking])

  function answerFor(q: string): Answer {
    const s = q.toLowerCase()
    const low = products.flatMap((p) => p.variants.filter((v) => v.stock <= p.lowStockAt).map((v) => ({ p, v })))
    const pending = orders.filter((o) => o.status === 'pending')
    if (s.includes('restock') || s.includes('stock'))
      return {
        text: `I found ${low.length} variants at or below their low-stock threshold. Ranked by sales velocity, these three need attention first:`,
        chart: low.slice(0, 6).map(({ p, v }) => ({ name: `${p.name.split(' ').at(-1)} ${v.color}/${v.size}`, a: v.stock, b: p.lowStockAt })),
        chartLabel: ['Units in stock', 'Threshold'],
        recs: [
          { title: 'Restock Indigo Kurti — Black / L', evidence: ['2 units left (inventory)', 'Avg. 3.1 units sold/day (last 14 days)', '41 inquiries in 24h'], confidence: 'High', explanation: 'At current pace this variant sells out within a day, while inquiries are rising.', action: 'Create a restock draft of 30 units for supplier review.', cta: 'Open inventory', route: 'inventory' },
          { title: 'Reorder Oversized Tee — Olive', evidence: ['Two Olive sizes at 0–3 units', 'Tee is your #1 unit seller'], confidence: 'Medium', explanation: 'Olive sizes are depleting faster than Black and White.', action: 'Review Olive variants and adjust stock after supplier confirmation.', cta: 'Review variants', route: 'inventory' },
        ],
      }
    if (s.includes('pending'))
      return {
        text: `You have ${pending.length} pending orders worth ${fmtBDT(pending.reduce((a, o) => a + orderTotal(o), 0))}. ${pending.filter((o) => o.method === 'COD').length} are Cash on Delivery. The oldest has been waiting about 3 hours.`,
        stats: [{ label: 'Pending', value: String(pending.length), trend: 33 }, { label: 'Value', value: fmtBDT(pending.reduce((a, o) => a + orderTotal(o), 0)) }, { label: 'Avg. wait', value: '1h 48m' }],
        recs: [{ title: 'Confirm pending Messenger orders', evidence: [`${pending.filter((o) => o.source === 'messenger').length} from Messenger`, 'Unconfirmed COD orders have higher return risk'], confidence: 'High', explanation: 'A quick confirmation call or message reduces COD returns.', action: 'Open pending orders and confirm them in bulk.', cta: 'Review orders', route: 'orders', param: 'status:pending' }],
      }
    if (s.includes('post') || s.includes('facebook'))
      return {
        text: 'Based on your own catalog and inbox activity, the Lawn Three-Piece Set is a strong candidate for tonight’s post. Your audience engagement has historically peaked between 8–10 PM on Fridays.',
        recs: [{ title: 'Post: Three-Piece offer at 8:30 PM', evidence: ['174 inquiries this month', 'Discount active: ৳3,200 → ৳2,850', 'Stock healthy across Rose and Mint'], confidence: 'Medium', explanation: 'A product with active demand, a live discount and healthy stock is a low-risk promotion.', action: 'Draft a Banglish caption in Marketing Studio and schedule for review.', cta: 'Draft post', route: 'marketing', param: 'create' }],
      }
    if (s.includes('ad') || s.includes('advertis'))
      return {
        text: 'Across 4 active campaigns, overall cost per order is ৳176. One campaign is driving most of the increase:',
        chart: [{ name: 'Mon', a: 212 }, { name: 'Tue', a: 226 }, { name: 'Wed', a: 241 }, { name: 'Thu', a: 255 }, { name: 'Fri', a: 262 }, { name: 'Sat', a: 270 }, { name: 'Sun', a: 268 }],
        chartLabel: ['Cost per order (৳), Panjabi Festive'],
        recs: [
          { title: 'Refresh creative on “Panjabi Festive — Sales”', evidence: ['Cost per order ৳212 → ৳268 (+26%)', 'Frequency 3.4 — audience fatigue likely', 'CTR 1.8% (was 2.2%)'], confidence: 'Medium', explanation: 'Rising frequency with falling CTR usually signals creative fatigue.', action: 'Prepare a new creative variant as a draft. Nothing will be published or spent.', cta: 'Open campaign', route: 'ads', param: 'cm2' },
          { title: 'Shift budget toward Kurti Messenger Leads', evidence: ['Cost per message ৳22, stable', '18% message-to-order conversion'], confidence: 'Low', explanation: 'This campaign is efficient, but stock for the best-selling variant is limited.', action: 'Review only after restocking Black / L.', cta: 'View ads', route: 'ads' },
        ],
      }
    if (s.includes('inquir') || s.includes('conversion'))
      return {
        text: 'These products get many inquiries relative to the orders they convert. Common blockers in conversations are price questions and size availability.',
        chart: [...products].sort((a, b) => b.inquiries / b.sold - a.inquiries / a.sold).slice(0, 5).map((p) => ({ name: p.name.split(' ').slice(0, 2).join(' '), a: p.inquiries, b: Math.round(p.sold * 0.4) })),
        chartLabel: ['Inquiries', 'Orders'],
        recs: [{ title: 'Add price & size info to the Jamdani post', evidence: ['205 inquiries vs 74 sold', '62% of questions ask price ("price koto")'], confidence: 'High', explanation: 'Answering the most common question up-front reduces drop-off.', action: 'Create a saved reply and update the product description.', cta: 'Open product', route: 'products', param: 'p4' }],
      }
    return {
      text: `Today so far: ${orders.slice(0, 7).length} orders worth ${fmtBDT(orders.slice(0, 7).reduce((a, o) => a + orderTotal(o), 0))}, up 12% vs the same time last week. Messenger drove 58% of order value. Top product: Indigo Block-Print Kurti.`,
      stats: [{ label: 'Revenue', value: fmtBDT(orders.slice(0, 7).reduce((a, o) => a + orderTotal(o), 0)), trend: 12.4 }, { label: 'Orders', value: '7', trend: 8.1 }, { label: 'AOV', value: fmtBDT(2310), trend: 3.9 }],
      chart: [{ name: '9AM', a: 2 }, { name: '12PM', a: 5 }, { name: '3PM', a: 3 }, { name: '6PM', a: 6 }, { name: '9PM', a: 9 }].map((d) => ({ ...d, a: d.a * 1800 })),
      chartLabel: ['Revenue (৳)'],
      recs: [{ title: 'Respond to 7 unread inquiries', evidence: ['Evening is your peak inquiry window', 'Avg. first response today: 14 min'], confidence: 'High', explanation: 'Faster replies during peak hours correlate with higher conversion in your store.', action: 'Open the inbox and use AI drafts to clear the queue.', cta: 'Open inbox', route: 'inbox' }],
    }
  }

  async function ask(q: string) {
    if (!q.trim() || thinking) return
    const id = uid()
    setTurns((t) => [...t, { id, q }])
    setInput('')
    for (const step of ['Reading orders and payments…', 'Checking inventory and inbox activity…', 'Drafting recommendations…']) {
      setThinking(step)
      await sleep(550)
    }
    setThinking(null)
    setTurns((t) => t.map((x) => (x.id === id ? { ...x, a: answerFor(q) } : x)))
  }

  return (
    <div className="flex h-full min-h-0">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-line bg-surface p-3 lg:flex">
        <Button variant="secondary" size="sm" icon={<Plus />} className="w-full justify-start" onClick={() => setTurns([])}>New conversation</Button>
        <div className="mt-4 px-2 pb-1 text-[11px] font-medium tracking-wide text-subtle uppercase">Recent</div>
        {history.map((h) => <button key={h} onClick={() => ask(h)} className="cursor-pointer truncate rounded-ui px-2 py-1.5 text-left text-[13px] text-muted hover:bg-surface-2 hover:text-fg">{h}</button>)}
        <div className="mt-auto rounded-ui border border-line bg-surface-2/60 p-3 text-xs text-muted">
          <div className="mb-1 flex items-center gap-1.5 font-medium text-fg"><ShieldCheck className="size-3.5 text-success" />Approval required</div>
          NexOps AI never sends messages, changes stock or spends budget without your approval.
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl px-4 py-8">
            {turns.length === 0 && (
              <div className="pt-4 text-center">
                <div className="relative mx-auto grid size-14 place-items-center rounded-2xl bg-primary text-white shadow-pop">
                  <Sparkles className="size-7" />
                  <span className="absolute -inset-2 -z-10 rounded-3xl bg-primary/15 blur-xl" />
                </div>
                <h1 className="mt-5 text-display font-semibold">How can I help your business today?</h1>
                <p className="mx-auto mt-2 max-w-md text-[13px] text-muted">Ask about sales, stock, orders, customers or marketing. Answers are drawn from your NexOps demo data and clearly labelled.</p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {[['Orders', <Clock key="o" />], ['Inventory', <Package key="i" />], ['Inbox', <MessageSquare key="m" />], ['Ads', <Target key="a" />], ['Marketing', <Megaphone key="k" />]].map(([l, ic]) => (
                    <span key={l as string} className="inline-flex h-6 items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-[11.5px] text-muted [&_svg]:size-3"><span className="text-success">{ic}</span>{l as string}</span>
                  ))}
                </div>
                <div className="mt-8 mb-2 text-left text-[11px] font-medium tracking-wide text-subtle uppercase">Try asking</div>
                <div className="grid gap-2.5 text-left sm:grid-cols-2">
                  {suggestions.map((s) => (
                    <button key={s.q} onClick={() => ask(s.q)} className="group flex cursor-pointer items-start gap-3 rounded-card border border-line bg-surface p-4 text-left transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-pop">
                      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary-subtle text-primary [&_svg]:size-4">{s.icon}</span>
                      <span className="min-w-0 flex-1 text-[13px] leading-snug font-medium">{s.q}</span>
                      <ArrowUp className="mt-0.5 size-4 shrink-0 rotate-45 text-subtle opacity-0 transition-opacity group-hover:opacity-100" />
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="space-y-8">
              {turns.map((t) => (
                <div key={t.id} className="space-y-4">
                  <div className="flex justify-end"><div className="max-w-[80%] rounded-2xl rounded-br-md bg-surface-2 px-4 py-2.5 text-[13.5px]">{t.q}</div></div>
                  {t.a && <AnswerView a={t.a} onAction={setApprove} />}
                </div>
              ))}
              {thinking && (
                <div className="flex items-center gap-3 text-[13px] text-muted"><NexLogo mark className="[&_svg]:size-6" /><Loader2 className="size-4 animate-spin text-primary" />{thinking}</div>
              )}
              <div ref={endRef} />
            </div>
          </div>
        </div>
        <div className="border-t border-line bg-bg px-4 py-4">
          <form onSubmit={(e) => { e.preventDefault(); ask(input) }} className="mx-auto flex max-w-3xl items-end gap-2 rounded-card border border-line bg-surface p-2 shadow-[0_1px_2px_rgb(15_23_42/0.04)] focus-within:border-primary focus-within:ring-3 focus-within:ring-primary/15">
            <textarea value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(input) } }} rows={1} placeholder="Ask NexOps AI about your business…" aria-label="Ask NexOps AI" className="max-h-32 min-h-9 flex-1 resize-none bg-transparent px-2 py-2 text-[13.5px] outline-none placeholder:text-subtle" />
            <Button type="submit" variant="primary" size="icon-sm" aria-label="Send" disabled={!input.trim() || !!thinking}><ArrowUp /></Button>
          </form>
          <p className="mx-auto mt-2 max-w-3xl text-center text-[11px] text-subtle">AI suggestions can be wrong. Observed data and AI suggestions are labeled separately. Powered by a simulated Qwen3 engine.</p>
        </div>
      </div>
      <Confirm
        open={!!approve}
        onClose={() => setApprove(null)}
        title="Approve this action?"
        body={<>{approve?.action}<br /><br />You’ll be taken to the relevant page to review before anything changes.</>}
        confirmLabel="Approve & continue"
        onConfirm={() => { if (approve) { toast({ title: 'Action approved', body: approve.title }); navigate(approve.route, approve.param) } }}
      />
    </div>
  )
}

function AnswerView({ a, onAction }: { a: Answer; onAction: (r: Rec) => void }) {
  const [vote, setVote] = useState<0 | 1 | -1>(0)
  return (
    <div className="flex animate-rise gap-3">
      <NexLogo mark className="mt-0.5 [&_svg]:size-6" />
      <div className="min-w-0 flex-1 space-y-3">
        <p className="text-[13.5px] leading-relaxed">{a.text}</p>
        {(a.stats || a.chart) && (
          <Card className="p-4">
            <div className="mb-3 flex items-center gap-1.5 text-[11px] font-medium text-muted"><Database className="size-3.5" />Observed data · demo store</div>
            {a.stats && <div className="grid grid-cols-3 gap-3">{a.stats.map((s) => <div key={s.label}><div className="text-[11px] text-muted">{s.label}</div><div className="tabular text-lg font-semibold">{s.value}</div>{s.trend !== undefined && <Trend value={s.trend} />}</div>)}</div>}
            {a.chart && (
              <div className={cn('h-44', a.stats && 'mt-4')}>
                <ResponsiveContainer>
                  <BarChart data={a.chart} margin={{ left: -12, right: 4 }}>
                    <CartesianGrid {...grid} />
                    <XAxis dataKey="name" {...axis} interval={0} tick={{ fontSize: 10 }} height={36} />
                    <YAxis {...axis} />
                    <Tooltip content={<ChartTooltip names={{ a: a.chartLabel?.[0] ?? '', b: a.chartLabel?.[1] ?? '' }} />} cursor={{ fill: 'var(--c-surface-2)' }} />
                    <Bar dataKey="a" fill="var(--c-primary)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
                    {a.chart[0].b !== undefined && <Bar dataKey="b" fill="var(--c-border-strong)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>
        )}
        {a.recs?.map((r) => (
          <Card key={r.title} className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 border-b border-line bg-primary-subtle/30 px-4 py-2.5">
              <Lightbulb className="size-4 text-primary" />
              <span className="text-[13px] font-semibold">{r.title}</span>
              <span className="flex-1" />
              <AIBadge label="AI suggestion" />
              <Badge tone={r.confidence === 'High' ? 'success' : r.confidence === 'Medium' ? 'warning' : 'neutral'}>{r.confidence} confidence</Badge>
            </div>
            <div className="grid gap-4 p-4 sm:grid-cols-2">
              <div>
                <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-muted"><Database className="size-3.5" />Evidence (observed)</div>
                <ul className="space-y-1 text-[13px]">{r.evidence.map((e) => <li key={e} className="flex gap-2"><span className="mt-2 size-1 shrink-0 rounded-full bg-subtle" />{e}</li>)}</ul>
              </div>
              <div>
                <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-muted"><Sparkles className="size-3.5" />Why & what next</div>
                <p className="text-[13px] text-muted">{r.explanation}</p>
                <p className="mt-1.5 text-[13px]"><span className="font-medium">Suggested:</span> {r.action}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 border-t border-line px-4 py-2.5">
              <Button size="sm" variant="primary" onClick={() => onAction(r)}>{r.cta}</Button>
              <span className="text-[11px] text-subtle">Requires your approval</span>
            </div>
          </Card>
        ))}
        <div className="flex gap-1 text-subtle">
          <IconBtn label="Copy" onClick={() => navigator.clipboard?.writeText(a.text)}><Copy /></IconBtn>
          <IconBtn label="Helpful" active={vote === 1} onClick={() => setVote(1)}>{vote === 1 ? <Check /> : <ThumbsUp />}</IconBtn>
          <IconBtn label="Not helpful" active={vote === -1} onClick={() => setVote(-1)}><ThumbsDown /></IconBtn>
        </div>
      </div>
    </div>
  )
}
const IconBtn = ({ children, label, onClick, active }: { children: ReactNode; label: string; onClick: () => void; active?: boolean }) => (
  <button aria-label={label} title={label} onClick={onClick} className={cn('grid size-7 cursor-pointer place-items-center rounded-md hover:bg-surface-2 hover:text-fg [&_svg]:size-3.5', active && 'text-primary')}>{children}</button>
)
