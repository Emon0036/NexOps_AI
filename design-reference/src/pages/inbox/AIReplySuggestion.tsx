import { useEffect, useState } from 'react'
import { BookOpen, Check, ChevronDown, CornerDownLeft, Loader2, Pencil, RefreshCw, ShieldCheck, Sparkles, TriangleAlert, X } from 'lucide-react'
import { Button, Textarea } from '../../components/ui'
import { analyze } from './ai'
import { variantLabel, type Account, type IConversation, type IProduct } from '../../data/inbox'
import { cn } from '../../lib/utils'

export type AIPhase = 'idle' | 'analyzing' | 'ready' | 'dismissed'
export type AIState = { phase: AIPhase; idx: number; key: string }

const Pill = ({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: 'neutral' | 'warn' | 'ok' }) => (
  <span className={cn('inline-flex h-[22px] items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-[11px]', tone === 'warn' ? 'bg-warning-subtle text-warning' : tone === 'ok' ? 'bg-success-subtle text-success' : 'border border-line text-muted')}>{children}</span>
)

export function AIReplySuggestion({ conv, account, catalog, state, onGenerate, onRegenerate, onDismiss, onUse, onApprove, onCreateOrder, enabled }: {
  conv: IConversation; account: Account; catalog: IProduct[]; state: AIState; enabled: boolean
  onGenerate: () => void; onRegenerate: () => void; onDismiss: () => void; onUse: (text: string) => void; onApprove: (text: string) => void; onCreateOrder: (p?: IProduct, v?: string) => void
}) {
  const a = analyze(conv, catalog, account)
  const reply = a.replies[state.idx % a.replies.length]
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(reply)
  const [open, setOpen] = useState(true)
  const [why, setWhy] = useState(false)
  useEffect(() => { setText(reply); setEditing(false) }, [reply, conv.id])
  const lastFromCustomer = conv.messages.filter((m) => m.from !== 'note' && m.from !== 'system').at(-1)?.from === 'customer'
  const wrap = 'mx-4 mb-3 md:mx-6'

  if (!enabled) return <div className={cn(wrap, 'flex items-center gap-2 text-xs text-muted')}><Sparkles className="size-3.5" />AI suggestions are off in Settings → AI Preferences.</div>
  if (conv.status === 'resolved' || !lastFromCustomer) return null
  if (state.phase === 'dismissed') return <div className={wrap}><button onClick={onGenerate} className="flex cursor-pointer items-center gap-1.5 text-xs font-medium text-primary hover:underline"><Sparkles className="size-3.5" />Show AI suggestion</button></div>

  if (state.phase === 'idle')
    return (
      <div className={cn(wrap, 'flex items-center gap-3 rounded-card bg-surface-2/60 px-3.5 py-2.5')}>
        <Sparkles className="size-4 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <div className="text-[13px]">AI reply assistant</div>
          <div className="flex items-center gap-1 truncate text-[11.5px] text-muted"><BookOpen className="size-3 shrink-0 text-success" />Answers from {a.source}{catalog.length === 0 ? ' · no products linked' : ''}</div>
        </div>
        <Button size="sm" variant="subtle" onClick={onGenerate}>Generate reply</Button>
      </div>
    )
  if (state.phase === 'analyzing')
    return (
      <div className={cn(wrap, 'flex items-center gap-3 rounded-card bg-surface-2/60 px-3.5 py-3')} aria-busy>
        <Loader2 className="size-4 animate-spin text-primary" />
        <span className="text-[13px] text-muted">Reading the message and checking the {account.name} catalog…</span>
      </div>
    )

  return (
    <div className={cn(wrap, 'animate-rise overflow-hidden rounded-card bg-surface-2/60')}>
      <div className="flex items-center gap-2 px-3.5 pt-3">
        <Sparkles className="size-4 shrink-0 text-primary" />
        <span className="text-[13px] whitespace-nowrap">Suggested reply</span>
        <span className="hidden min-w-0 items-center gap-1 truncate text-[11.5px] text-muted sm:flex"><BookOpen className="size-3 shrink-0 text-success" />{a.source}</span>
        <span className="flex-1" />
      </div>
      {open && (
        <div className="space-y-3 px-3.5 pt-2.5 pb-3.5">
          {editing ? <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} aria-label="Edit suggested reply" autoFocus /> : <p className="border-l-2 border-primary/30 py-0.5 pl-3.5 text-[13.5px] leading-relaxed">{reply}</p>}
          <div>
            <button onClick={() => setWhy((w) => !w)} aria-expanded={why} className="flex cursor-pointer items-center gap-1 text-[11.5px] text-muted hover:text-fg"><ChevronDown className={cn('size-3 transition-transform', !why && '-rotate-90')} />Why this reply?</button>
            {why && (
              <div className="mt-2 animate-fade-in space-y-2">
                <div className="flex flex-wrap gap-1.5">
                  <Pill>{a.language}</Pill>
                  <Pill>{a.intent}</Pill>
                  {a.color && <Pill>Color · {a.color}</Pill>}
                  {a.size && <Pill>Size · {a.size}</Pill>}
                  {a.product ? <Pill>{a.product.name}</Pill> : <Pill tone="warn"><TriangleAlert className="size-3" />Product not identified</Pill>}
                  {a.variant && <Pill tone={a.variant.stock > 0 ? 'ok' : 'warn'}><ShieldCheck className="size-3" />{a.variant.stock > 0 ? `${a.variant.stock} in stock · ${variantLabel(a.variant)}` : 'Out of stock'}</Pill>}
                </div>
                <p className="text-[11.5px] text-muted">{a.action}{a.grounded ? '' : ' No price or stock is stated.'}</p>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {editing ? (
              <>
                <Button size="sm" variant="primary" icon={<Check />} disabled={!text.trim()} onClick={() => onApprove(text)}>Approve & send</Button>
                <Button size="sm" onClick={() => { setEditing(false); setText(reply) }}>Cancel</Button>
              </>
            ) : (
              <>
                <Button size="sm" variant="secondary" icon={<CornerDownLeft />} onClick={() => onUse(reply)}>Use reply</Button>
                <Button size="sm" variant="ghost" icon={<Pencil />} onClick={() => setEditing(true)}>Edit</Button>
                <Button size="sm" variant="ghost" icon={<RefreshCw />} onClick={onRegenerate}>Regenerate</Button>
                <Button size="sm" variant="ghost" icon={<X />} onClick={onDismiss}>Dismiss</Button>
                {a.variant && a.variant.stock > 0 && <Button size="sm" variant="subtle" className="ml-auto" onClick={() => onCreateOrder(a.product, variantLabel(a.variant!))}>Create order</Button>}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
