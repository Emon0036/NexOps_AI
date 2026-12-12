import { useEffect, useMemo, useRef, useState } from 'react'
import { Archive, Check, CheckCheck, ChevronLeft, CircleCheck, Image as ImageIcon, MoreHorizontal, PanelRight, Paperclip, MessageSquareQuote, Smile, Send, ShoppingBag, ShoppingCart, Star, StickyNote, Sparkles, RotateCcw, Link2, UserPlus, WifiOff, X, EyeOff, Lock } from 'lucide-react'
import { Avatar, Badge, Button, Menu, MenuItem, ProductThumb, Textarea } from '../../components/ui'
import { AccountAvatar } from './AccountNavigation'
import { AIReplySuggestion, type AIState } from './AIReplySuggestion'
import { canAccess, productPriceOf, type Account, type IConversation, type ICustomer, type IMessage, type IProduct } from '../../data/inbox'
import { team } from '../../data/mock'
import { cn, fmtBDT, fmtTime, sleep } from '../../lib/utils'
import { empName, useInboxActions } from './useInbox'
import { useStore } from '../../store'

/* ---------------- Moderator assignment ---------------- */
export function ModeratorAssignmentDropdown({ conv, accountId, canAssign, onAssign, compact }: { conv: IConversation; accountId: string; canAssign: boolean; onAssign: (id?: string) => void; compact?: boolean }) {
  const { inbox } = useInboxActions()
  const { members } = useStore()
  const current = team.find((m) => m.id === conv.assigneeId)
  const eligible = members.filter((m) => m.status === 'active' && m.role !== 'Viewer' && canAccess(m.id, accountId, inbox.access))
  const trigger = (toggle: () => void) => (
    <button onClick={toggle} disabled={!canAssign} title={canAssign ? 'Assign moderator' : 'Only owners and managers can reassign'} aria-label={`Assigned to ${current?.name ?? 'nobody'}. Change assignee`}
      className="flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-ui px-2 text-[13px] hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-70">
      {current ? <Avatar name={current.name} hue={current.hue} size="xs" /> : <UserPlus className="size-4 text-muted" />}
      <span className={cn(compact ? 'hidden 2xl:inline' : 'inline')}>{current ? current.name.split(' ')[0] : 'Assign'}</span>
      {!canAssign && <Lock className="size-3 text-subtle" />}
    </button>
  )
  if (!canAssign) return trigger(() => {})
  return (
    <Menu width="w-64" trigger={({ toggle }) => trigger(toggle)}>
      {(close) => (
        <>
          <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-subtle">Team with access to this Page</div>
          {eligible.map((m) => (
            <MenuItem key={m.id} icon={<Avatar name={m.name} hue={m.hue} size="xs" />} hint={conv.assigneeId === m.id ? <Check className="size-4 text-primary" /> : <span className="text-[11px] text-subtle">{m.role}</span>} onClick={() => { onAssign(m.id); close() }}>{m.name}</MenuItem>
          ))}
          <div className="my-1 h-px bg-line" />
          <MenuItem icon={<X />} onClick={() => { onAssign(undefined); close() }} hint={!conv.assigneeId ? <Check className="size-4 text-primary" /> : undefined}>Unassigned</MenuItem>
          <p className="px-2.5 py-1.5 text-[11px] text-subtle">Moderators without Page access aren’t listed.</p>
        </>
      )}
    </Menu>
  )
}

/* ---------------- Connection banner ---------------- */
export function ConnectionStatusBanner({ account }: { account: Account }) {
  const { reconnect, toast } = useInboxActions()
  const [busy, setBusy] = useState(false)
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-danger/30 bg-danger-subtle px-4 py-2.5 text-[13px] text-danger">
      <WifiOff className="size-4 shrink-0" />
      <div className="min-w-0 flex-1"><span className="font-semibold">{account.name} is disconnected.</span> <span className="text-danger/90">{account.error} Sending is disabled — replies are never routed through another Page.</span></div>
      <Button size="xs" variant="danger" loading={busy} onClick={async () => { setBusy(true); await sleep(1500); reconnect(account.id); setBusy(false); toast({ title: `${account.name} reconnected (demo)`, body: 'Sending is available again.' }) }}>Reconnect Account</Button>
    </div>
  )
}

/* ---------------- Header ---------------- */
export function ConversationHeader({ conv, customer, account, canAssign, detailsOpen, onToggleDetails, onBack, onCreateOrder, onAssign, onResolve, onReopen, onStar, onArchive, onMarkUnread }: {
  conv: IConversation; customer: ICustomer; account: Account; canAssign: boolean; detailsOpen: boolean; onToggleDetails: () => void; onBack: () => void; onCreateOrder: () => void
  onAssign: (id?: string) => void; onResolve: () => void; onReopen: () => void; onStar: () => void; onArchive: () => void; onMarkUnread: () => void
}) {
  const tone = conv.status === 'open' ? 'info' : conv.status === 'pending' ? 'warning' : 'success'
  const { toast } = useInboxActions()
  return (
    <header className="flex h-16 shrink-0 items-center gap-3 border-b border-line/60 bg-surface px-3 md:px-5">
      <Button variant="ghost" size="icon-sm" className="md:hidden" aria-label="Back to conversations" onClick={onBack}><ChevronLeft /></Button>
      <Avatar name={customer.name} hue={customer.hue} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2"><span className="truncate text-[14px] font-medium">{customer.name}</span><span className="hidden items-center gap-1.5 text-xs text-muted sm:inline-flex"><span className={cn('size-1.5 rounded-full', tone === 'info' ? 'bg-info' : tone === 'warning' ? 'bg-warning' : 'bg-success')} />{conv.status[0].toUpperCase() + conv.status.slice(1)}</span></div>
        <div className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted"><AccountAvatar account={account} size="xs" badge={false} /><span className="truncate">{account.platform === 'facebook' ? 'Messenger' : 'Instagram'} · <span className="font-medium text-fg/80">{account.name}</span></span></div>
      </div>
      <ModeratorAssignmentDropdown conv={conv} accountId={account.id} canAssign={canAssign} onAssign={onAssign} compact />
      <Button size="md" variant="subtle" icon={<ShoppingCart />} className="shrink-0" onClick={onCreateOrder} disabled={account.status === 'error'} aria-label="Create order"><span className="hidden sm:inline">Create order</span></Button>
      <Button variant="ghost" size="icon" aria-label="Toggle customer details" title="Customer details" aria-pressed={detailsOpen} onClick={onToggleDetails} className={cn('shrink-0', detailsOpen && 'bg-surface-2')}><PanelRight /></Button>
      <Menu trigger={({ toggle }) => <Button variant="ghost" size="icon" aria-label="More actions" onClick={toggle}><MoreHorizontal /></Button>}>
        {(close) => (
          <>
            {conv.status === 'resolved' ? <MenuItem icon={<RotateCcw />} onClick={() => { onReopen(); close() }}>Reopen conversation</MenuItem> : <MenuItem icon={<CircleCheck />} onClick={() => { onResolve(); close() }}>Mark resolved</MenuItem>}
            <MenuItem icon={<Star className={conv.starred ? 'fill-warning text-warning' : ''} />} onClick={() => { onStar(); close() }}>{conv.starred ? 'Remove star' : 'Star conversation'}</MenuItem>
            <MenuItem icon={<EyeOff />} onClick={() => { onMarkUnread(); close() }}>Mark as unread</MenuItem>
            <MenuItem icon={<Archive />} onClick={() => { onArchive(); close() }}>{conv.archived ? 'Unarchive' : 'Archive'}</MenuItem>
            <MenuItem icon={<Link2 />} onClick={() => { close(); toast({ title: 'Conversation link copied', body: `${account.name} · ${customer.name}` }) }}>Copy link</MenuItem>
          </>
        )}
      </Menu>
    </header>
  )
}

/* ---------------- Messages ---------------- */
const dayLabel = (iso: string) => {
  const d = new Date(iso), t = new Date()
  const diff = Math.round((new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 864e5)
  return diff === 0 ? 'Today' : diff === 1 ? 'Yesterday' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
}

export function MessageBubble({ m, platform, catalog, meta = true }: { m: IMessage; platform: Account['platform']; catalog: IProduct[]; meta?: boolean }) {
  if (m.from === 'system')
    return <div className="flex justify-center"><span className="inline-flex items-center gap-1.5 rounded-full bg-success-subtle px-3 py-1 text-[11.5px] text-success"><ShoppingBag className="size-3.5" />{m.text} · {fmtTime(m.at)}</span></div>
  if (m.from === 'note')
    return (
      <div className="mx-auto flex max-w-lg items-start gap-2 rounded-ui bg-warning-subtle/70 px-3 py-2 text-[12.5px]">
        <StickyNote className="mt-0.5 size-3.5 shrink-0 text-warning" />
        <div><span className="font-medium">{m.by}</span> <span className="text-muted">· internal note · only your team · {fmtTime(m.at)}</span><div className="mt-0.5">{m.text}</div></div>
      </div>
    )
  const out = m.from === 'agent'
  const p = m.productId ? catalog.find((x) => x.id === m.productId) : undefined
  return (
    <div className={cn('flex animate-rise', out ? 'justify-end' : '')}>
      <div className={cn('flex min-w-0 max-w-[min(520px,82%)] flex-col', out ? 'items-end' : 'items-start')}>
        {m.attachment && (
          <div className="mb-1 overflow-hidden rounded-xl bg-surface-2">
            <div className="grid h-36 w-52 place-items-center" style={{ background: `linear-gradient(145deg, ${m.attachment.tint ?? '#94a3b8'}33, ${m.attachment.tint ?? '#94a3b8'}66)` }}><ImageIcon className="size-8 opacity-60" style={{ color: m.attachment.tint ?? '#64748b' }} strokeWidth={1.5} /></div>
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] text-muted"><Paperclip className="size-3" />{m.attachment.name}</div>
          </div>
        )}
        {m.text && <div className={cn('rounded-2xl px-3.5 py-2 text-[13.5px] leading-relaxed whitespace-pre-line', out ? 'rounded-br-md bg-primary-subtle text-fg' : 'rounded-bl-md bg-surface-2')}>{m.text}</div>}
        {p && (
          <div className="mt-1.5 flex w-64 items-center gap-3 rounded-card border border-line/70 bg-surface p-2.5">
            <ProductThumb p={p} /><div className="min-w-0"><div className="truncate text-[13px] font-medium">{p.name}</div><div className="text-xs text-muted">{fmtBDT(productPriceOf(p))} · {p.sku}</div></div>
          </div>
        )}
        {meta && <div className="mt-1 flex items-center gap-1 px-1 text-[10.5px] text-subtle">
          {out && m.by && <span>{m.by.split(' ')[0]}{m.ai ? ' · AI-assisted' : ''} ·</span>}
          {fmtTime(m.at)}
          {out && (platform === 'instagram' ? <span className={m.read ? 'text-primary' : ''}>· {m.read ? 'Seen' : 'Sent'}</span> : m.read ? <CheckCheck className="size-3 text-primary" aria-label="Seen" /> : <Check className="size-3" aria-label="Sent" />)}
        </div>}
      </div>
    </div>
  )
}

function MessageTimeline({ conv, customer, account, catalog, typing }: { conv: IConversation; customer: ICustomer; account: Account; catalog: IProduct[]; typing: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }, [conv.id, conv.messages.length, typing])
  let lastDay = ''
  return (
    <div ref={ref} className="quiet-scroll min-h-0 flex-1 overflow-y-auto bg-surface px-4 py-6 md:px-6" aria-live="polite"><div className="mx-auto w-full max-w-3xl space-y-4">
      {conv.messages.map((m, i) => {
        const nx = conv.messages[i + 1]
        // show the timestamp only under the last message of a run from the same sender
        const meta = !nx || nx.from !== m.from || new Date(nx.at).getTime() - new Date(m.at).getTime() > 5 * 60000 || dayLabel(nx.at) !== dayLabel(m.at)
        const d = dayLabel(m.at)
        const sep = d !== lastDay ? ((lastDay = d), <div key={`d${m.id}`} className="flex items-center justify-center py-1 text-[11px] text-subtle">{d}</div>) : null
        return <div key={m.id} className={cn('space-y-4', !meta && '!mt-1.5')}>{sep}<MessageBubble m={m} platform={account.platform} catalog={catalog} meta={meta} /></div>
      })}
      {typing && <div className="flex items-end gap-2"><Avatar name={customer.name} hue={customer.hue} size="xs" /><div className="flex gap-1 rounded-2xl rounded-bl-md border border-line bg-surface px-3.5 py-3" aria-label={`${customer.name} is typing`}>{[0, 1, 2].map((i) => <span key={i} className="size-1.5 animate-bounce rounded-full bg-subtle" style={{ animationDelay: `${i * 120}ms` }} />)}</div></div>}
      </div>
    </div>
  )
}

/* ---------------- Composer ---------------- */
const saved = [
  { t: 'Delivery charge', b: 'Dhaka er bhitore delivery charge ৳70, Dhaka er baire ৳130. 2–3 diner moddhe delivery hoy.' },
  { t: 'Payment options', b: 'Amra Cash on Delivery, bKash, Nagad ebong card payment accept kori.' },
  { t: 'Order details', b: 'Order confirm korte apnar naam, phone number ar puro address din please.' },
  { t: 'Exchange policy', b: '7 diner moddhe unused product exchange kora jabe. Product er chobi pathale process kore dibo.' },
]
const emojis = ['😊', '👍', '🙏', '❤️', '🎉', '🔥', '😍', '✅', '📦', '🚚', '💳', '😅', '🤝', '✨', '👌', '🙌']

function MessageComposer({ account, customer, draft, setDraft, mode, setMode, attach, setAttach, disabled, onSend, onAI }: {
  account: Account; customer: ICustomer; draft: string; setDraft: (s: string) => void; mode: 'reply' | 'note'; setMode: (m: 'reply' | 'note') => void
  attach: string | null; setAttach: (a: string | null) => void; disabled: boolean; onSend: () => void; onAI: () => void
}) {
  const ta = useRef<HTMLTextAreaElement>(null)
  const note = mode === 'note'
  const insert = (t: string) => { setDraft(draft + t); ta.current?.focus() }
  return (
    <div className="bg-surface px-4 pt-1 pb-4 md:px-6">
      <div className={cn('mx-auto w-full max-w-3xl overflow-hidden rounded-card border transition-colors', note ? 'border-warning/40 bg-warning-subtle/40' : 'border-line bg-surface focus-within:border-line-strong', disabled && 'opacity-60')}>
        <div className="flex items-center gap-2 px-3.5 pt-2.5 text-[11.5px]">
          {note ? <span className="flex items-center gap-1.5 font-medium text-warning"><StickyNote className="size-3.5" />Internal note · visible to your team only</span> : (
            <span className="flex min-w-0 items-center gap-1.5 text-muted"><AccountAvatar account={account} size="xs" /><span className="truncate">Replying as <span className="font-semibold text-fg">{account.name}</span><span className="hidden sm:inline"> · {account.platform === 'facebook' ? 'Messenger' : 'Instagram'}</span></span></span>
          )}
          {disabled && <Badge tone="danger" className="ml-auto">Sending disabled</Badge>}
        </div>
        {attach && <div className="flex items-center gap-2 px-3.5 pt-2.5"><span className="inline-flex items-center gap-1.5 rounded-md bg-surface-2 py-1 pr-1 pl-2 text-xs"><ImageIcon className="size-3.5 text-muted" />{attach}<button aria-label="Remove attachment" onClick={() => setAttach(null)} className="grid size-4 cursor-pointer place-items-center rounded hover:bg-surface-3"><X className="size-3" /></button></span></div>}
        <Textarea ref={ta} value={draft} disabled={disabled} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); onSend() } }} rows={2}
          placeholder={disabled ? `${account.name} is disconnected` : note ? 'Write a note for your team…' : `Message ${customer.name.split(' ')[0]}…`} aria-label="Message" className="min-h-[56px] border-0 bg-transparent px-3.5 focus:border-0 focus:ring-0" />
        <div className="flex items-center gap-1 px-2.5 pb-2.5">
          <Button variant="ghost" size="icon-sm" aria-label="Attach image" title="Attach image" disabled={disabled || note} onClick={() => setAttach(`photo_${Math.floor(1000 + Math.random() * 9000)}.jpg`)}><Paperclip /></Button>
          <Menu align="left" width="w-72" trigger={({ toggle }) => <Button variant="ghost" size="icon-sm" aria-label="Saved replies" title="Saved replies" disabled={disabled} onClick={toggle}><MessageSquareQuote /></Button>}>
            {(close) => (<><div className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-subtle">Saved replies</div>{saved.map((r) => <button key={r.t} onClick={() => { setDraft(r.b); close(); ta.current?.focus() }} className="block w-full cursor-pointer rounded-[6px] px-2.5 py-1.5 text-left hover:bg-surface-2"><div className="text-[13px] font-medium">{r.t}</div><div className="truncate text-xs text-muted">{r.b}</div></button>)}</>)}
          </Menu>
          <Menu align="left" width="w-60" trigger={({ toggle }) => <Button variant="ghost" size="icon-sm" aria-label="Emoji" title="Emoji" disabled={disabled} onClick={toggle}><Smile /></Button>}>
            {(close) => <div className="grid grid-cols-8 gap-0.5 p-1.5">{emojis.map((e) => <button key={e} aria-label={`Insert ${e}`} onClick={() => { insert(e); close() }} className="grid size-7 cursor-pointer place-items-center rounded text-base hover:bg-surface-2">{e}</button>)}</div>}
          </Menu>
          <span className="mx-1 h-4 w-px bg-line" />
          <Button variant="ghost" size="sm" icon={<StickyNote />} aria-pressed={note} onClick={() => setMode(note ? 'reply' : 'note')} className={note ? 'bg-warning-subtle text-warning hover:bg-warning-subtle' : ''}>Note</Button>
          <Button variant="ghost" size="sm" icon={<Sparkles />} className="text-primary" disabled={disabled || note} onClick={onAI}>AI assist</Button>
          <span className="flex-1" />
          <Button size="sm" variant="primary" icon={<Send />} disabled={disabled || (!draft.trim() && !attach)} onClick={onSend}>{note ? 'Add note' : 'Send'}</Button>
        </div>
      </div>
    </div>
  )
}

/* ---------------- Chat workspace ---------------- */
export function ChatWorkspace({ conv, customer, account, catalog, detailsOpen, onToggleDetails, onBack, onCreateOrder, canAssign, noteSignal }: {
  conv: IConversation; customer: ICustomer; account: Account; catalog: IProduct[]; detailsOpen: boolean; onToggleDetails: () => void; onBack: () => void
  onCreateOrder: (p?: IProduct, variant?: string) => void; canAssign: boolean; noteSignal: number
}) {
  const { inbox, patchConv, pushMsg, markMsgRead, toast } = useInboxActions()
  const { ai } = useStore()
  const [draft, setDraft] = useState('')
  const [mode, setMode] = useState<'reply' | 'note'>('reply')
  const [attach, setAttach] = useState<string | null>(null)
  const [typing, setTyping] = useState(false)
  const [aiStates, setAIStates] = useState<Record<string, AIState>>({})
  const lastCust = conv.messages.filter((m) => m.from === 'customer').at(-1)?.id ?? ''
  const st: AIState = aiStates[conv.id]?.key === lastCust ? aiStates[conv.id] : { phase: 'idle', idx: 0, key: lastCust }
  const setAI = (s: Partial<AIState>) => setAIStates((x) => ({ ...x, [conv.id]: { ...st, ...s, key: lastCust } }))
  const blocked = account.status === 'error'
  const me = empName(inbox.viewAs)

  useEffect(() => { setDraft(''); setMode('reply'); setAttach(null); setTyping(false) }, [conv.id])
  useEffect(() => { if (noteSignal) setMode('note') }, [noteSignal])

  const generate = async () => {
    setAI({ phase: 'analyzing', idx: 0 })
    await sleep(1100)
    setAI({ phase: 'ready', idx: 0 })
  }
  const regenerate = async () => {
    const next = st.idx + 1
    setAI({ phase: 'analyzing', idx: next })
    await sleep(800)
    setAI({ phase: 'ready', idx: next })
  }

  async function send(textIn: string, viaAI = false) {
    if (blocked) return
    const text = textIn.trim()
    if (mode === 'note' && !viaAI) {
      if (!text) return
      pushMsg(conv.id, { from: 'note', text, at: new Date().toISOString(), by: me })
      setDraft('')
      return toast({ title: 'Internal note added', body: 'Only your team can see this note.' })
    }
    if (!text && !attach) return
    const id = `out${Date.now()}`
    pushMsg(conv.id, { id, from: 'agent', text, at: new Date().toISOString(), by: me, ai: viaAI, read: false, attachment: attach ? { name: attach, tint: '#94a3b8' } : undefined }, { status: 'pending', assigneeId: conv.assigneeId ?? inbox.viewAs, unread: 0 })
    setDraft(''); setAttach(null); setAI({ phase: 'idle' })
    toast({ title: viaAI ? 'AI reply approved & sent (demo)' : 'Reply sent (demo)', body: `As ${account.name}. No real ${account.platform === 'facebook' ? 'Messenger' : 'Instagram'} message was delivered.` })
    sleep(1500).then(() => markMsgRead(conv.id, id))
    // Scripted follow-up so the AI journey can continue after the clarifying question
    const fu = conv.followUp
    if (fu) {
      patchConv(conv.id, { followUp: undefined })
      await sleep(2200)
      setTyping(true)
      await sleep(1800)
      setTyping(false)
      pushMsg(conv.id, { from: 'customer', text: fu.text, productId: fu.productId, at: new Date().toISOString(), read: false }, { status: 'open', unread: 1 })
    }
  }

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col" aria-label={`Conversation with ${customer.name}`}>
      <ConversationHeader conv={conv} customer={customer} account={account} canAssign={canAssign} detailsOpen={detailsOpen} onToggleDetails={onToggleDetails} onBack={onBack} onCreateOrder={() => onCreateOrder()}
        onAssign={(id) => { patchConv(conv.id, { assigneeId: id }); toast({ title: id ? `Assigned to ${empName(id)}` : 'Conversation unassigned' }) }}
        onResolve={() => { patchConv(conv.id, { status: 'resolved', unread: 0 }); toast({ title: 'Conversation resolved' }) }} onReopen={() => patchConv(conv.id, { status: 'open' })}
        onStar={() => patchConv(conv.id, { starred: !conv.starred })} onArchive={() => { patchConv(conv.id, { archived: !conv.archived }); toast({ title: conv.archived ? 'Moved back to inbox' : 'Conversation archived' }) }} onMarkUnread={() => patchConv(conv.id, { unread: 1 })} />
      {blocked && <ConnectionStatusBanner account={account} />}
      <MessageTimeline conv={conv} customer={customer} account={account} catalog={catalog} typing={typing} />
      {!blocked && (
        <AIReplySuggestion conv={conv} account={account} catalog={catalog} state={st} enabled={ai.enabled && ai.suggestions} onGenerate={generate} onRegenerate={regenerate} onDismiss={() => setAI({ phase: 'dismissed' })}
          onUse={(t) => { setMode('reply'); setDraft(t); setAI({ phase: 'idle' }); toast({ title: 'Reply added to composer', body: 'Review it, then press Send.', tone: 'info' }) }} onApprove={(t) => send(t, true)} onCreateOrder={onCreateOrder} />
      )}
      <MessageComposer account={account} customer={customer} draft={draft} setDraft={setDraft} mode={mode} setMode={setMode} attach={attach} setAttach={setAttach} disabled={blocked} onSend={() => send(draft)} onAI={generate} />
    </section>
  )
}
