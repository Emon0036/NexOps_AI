import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, Banknote, BookOpen, Check, CircleCheck, CreditCard, Minus, Plus, Search, TriangleAlert, Truck } from 'lucide-react'
import { Avatar, Badge, Button, Drawer, Field, Input, ProductThumb, Select, Textarea } from '../../components/ui'
import { AccountAvatar } from './AccountNavigation'
import { productPriceOf, variantLabel, type Account, type IConversation, type ICustomer, type IOrder, type IProduct, type Business } from '../../data/inbox'
import { cn, fmtBDT, sleep } from '../../lib/utils'
import { useInboxActions } from './useInbox'

const STEPS = ['Customer', 'Product', 'Variant', 'Delivery', 'Payment', 'Confirm']
const areas = ['Dhaka', 'Chattogram', 'Gazipur', 'Narayanganj', 'Sylhet', 'Rajshahi', 'Khulna', 'Cumilla', 'Barishal']

export function CreateOrderDrawer({ open, onClose, conv, customer, account, business, catalog, initial }: {
  open: boolean; onClose: () => void; conv: IConversation; customer: ICustomer; account: Account; business: Business; catalog: IProduct[]; initial?: { productId?: string; variant?: string }
}) {
  const { createOrder, toast, inbox } = useInboxActions()
  const [step, setStep] = useState(0)
  const [pq, setPq] = useState('')
  const [pid, setPid] = useState<string>()
  const [size, setSize] = useState<string>()
  const [color, setColor] = useState<string>()
  const [qty, setQty] = useState(1)
  const [d, setD] = useState({ name: '', phone: '', address: '', area: 'Dhaka', courier: 'Steadfast' })
  const [pay, setPay] = useState<'COD' | 'Online'>('COD')
  const [err, setErr] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState<IOrder | null>(null)

  useEffect(() => {
    if (!open) return
    const p = catalog.find((x) => x.id === initial?.productId)
    const v = p?.variants.find((x) => variantLabel(x) === initial?.variant)
    setStep(p ? 2 : 1); setPid(p?.id); setSize(v?.size); setColor(v?.color); setQty(1); setPq(''); setErr({}); setDone(null); setPay('COD')
    setD({ name: customer.name, phone: customer.phone.replace(/•••/g, '000'), address: `${customer.area}`, area: customer.city, courier: 'Steadfast' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, conv.id])

  const product = catalog.find((p) => p.id === pid)
  const sizes = useMemo(() => [...new Set(product?.variants.map((v) => v.size).filter(Boolean) as string[])], [product])
  const colors = useMemo(() => [...new Set(product?.variants.map((v) => v.color).filter(Boolean) as string[])], [product])
  const variant = product?.variants.find((v) => v.size === size && v.color === color)
  const stock = variant?.stock ?? 0
  const delivery = d.area === 'Dhaka' ? 70 : 130
  const subtotal = product ? productPriceOf(product) * qty : 0
  const total = subtotal + delivery
  const livePhone = /^01\d{9}$/.test(d.phone.replace(/\D/g, ''))

  const validate = () => {
    const e: Record<string, string> = {}
    if (step === 1 && !product) e.product = 'Select a product from the catalog'
    if (step === 2) {
      if (sizes.length && !size) e.size = 'Choose a size'
      if (colors.length && !color) e.color = 'Choose a color'
      if (!e.size && !e.color && stock < qty) e.qty = stock === 0 ? 'This variant is out of stock' : `Only ${stock} in stock`
    }
    if (step === 3) {
      if (!livePhone) e.phone = 'Enter an 11-digit mobile number (01XXXXXXXXX)'
      if (d.address.trim().length < 6) e.address = 'Enter a complete delivery address'
    }
    setErr(e)
    return !Object.keys(e).length
  }
  const next = () => validate() && setStep((s) => s + 1)
  // variant must exist: pick first valid when a product has only one axis
  const confirm = async () => {
    if (!product || !variant) return
    setSaving(true)
    await sleep(1000)
    const o: IOrder = {
      id: `${business.prefix}-${30000 + inbox.orders.length}`, customerId: customer.id, accountId: account.id,
      items: [{ productId: product.id, variant: variantLabel(variant), qty, price: productPriceOf(product) }], delivery, total, payment: pay, status: 'pending', date: new Date().toISOString(), courier: d.courier, address: `${d.address}, ${d.area}`,
    }
    createOrder(o, conv.id)
    setSaving(false); setDone(o)
    toast({ title: `Order ${o.id} created`, body: `${business.name} inventory updated · demo order, saved locally only.` })
  }
  const filtered = catalog.filter((p) => p.name.toLowerCase().includes(pq.toLowerCase()) || p.category.toLowerCase().includes(pq.toLowerCase()))
  const Chip = ({ on, disabled, onClick, children }: { on: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) => (
    <button disabled={disabled} onClick={onClick} className={cn('h-8 min-w-10 cursor-pointer rounded-ui border px-3 text-[13px] transition-colors disabled:cursor-not-allowed disabled:line-through disabled:opacity-40', on ? 'border-primary bg-primary text-white' : 'border-line hover:border-line-strong')}>{children}</button>
  )

  return (
    <Drawer open={open} onClose={onClose} width="max-w-lg" title={done ? 'Order created' : 'Create order'} subtitle={<span className="flex items-center gap-1.5"><AccountAvatar account={account} size="xs" />{business.name} · {customer.name}</span>}
      footer={done ? <><Button onClick={onClose}>Close</Button></> : (
        <>
          <span className="mr-auto text-xs text-muted">{product && <>Total <span className="tabular font-semibold text-fg">{fmtBDT(total)}</span></>}</span>
          {step > 0 && <Button onClick={() => setStep((s) => s - 1)}>Back</Button>}
          {step < 5 ? <Button variant="primary" onClick={next}>Continue<ArrowRight /></Button> : <Button variant="primary" icon={<Check />} loading={saving} onClick={confirm}>Confirm Order</Button>}
        </>
      )}>
      {!done && (
        <div className="border-b border-line px-5 py-3">
          <div className="flex items-center gap-1.5" role="progressbar" aria-valuemin={1} aria-valuemax={6} aria-valuenow={step + 1}>
            {STEPS.map((l, i) => <span key={l} title={l} className={cn('h-1 flex-1 rounded-full transition-colors', i <= step ? 'bg-primary' : 'bg-surface-2')} />)}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs"><span className="font-medium">Step {step + 1} of 6 · {STEPS[step]}</span><span className="text-muted">{step < 5 ? `Next: ${STEPS[step + 1]}` : 'Review and confirm'}</span></div>
        </div>
      )}
      <div className="p-5">
        {done ? (
          <div className="py-8 text-center">
            <div className="mx-auto grid size-12 animate-pop-in place-items-center rounded-full bg-success-subtle text-success"><CircleCheck className="size-6" /></div>
            <div className="mt-3 text-lg font-semibold">{done.id} created</div>
            <p className="mx-auto mt-1 max-w-sm text-[13px] text-muted">Added to {customer.name}’s orders and logged in the conversation. Stock was deducted from <span className="font-medium text-fg">{business.name}</span> inventory only.</p>
            <Badge className="mt-3">Demo order — no real fulfilment</Badge>
          </div>
        ) : (
          <div className="animate-fade-in" key={step}>
            {step === 0 && (
              <div className="space-y-3">
                <div className="flex items-center gap-3 rounded-card border border-line p-3.5"><Avatar name={customer.name} hue={customer.hue} size="lg" /><div className="min-w-0"><div className="text-[14px] font-semibold">{customer.name}</div><div className="text-xs text-muted">{customer.handle}</div><div className="text-xs text-muted">{customer.phone} · {customer.area}, {customer.city}</div></div><Badge tone="success" className="ml-auto"><Check className="size-3" />Auto-filled</Badge></div>
                <div className="flex items-start gap-2 rounded-ui bg-surface-2/60 p-3 text-xs text-muted"><BookOpen className="mt-0.5 size-3.5 shrink-0 text-success" />This order uses <span className="font-medium text-fg">{business.name}</span>’s catalog and inventory ({catalog.length} products) because the chat came through <span className="font-medium text-fg">{account.name}</span>.</div>
              </div>
            )}
            {step === 1 && (
              <div className="space-y-3">
                <div className="relative"><Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-subtle" /><Input value={pq} onChange={(e) => setPq(e.target.value)} placeholder={`Search ${business.name} products`} className="pl-8" aria-label="Search products" autoFocus /></div>
                <div className="space-y-2">
                  {filtered.map((p) => { const st = p.variants.reduce((a, v) => a + v.stock, 0); return (
                    <button key={p.id} onClick={() => { setPid(p.id); setSize(undefined); setColor(undefined); setQty(1) }} className={cn('flex w-full cursor-pointer items-center gap-3 rounded-ui border p-3 text-left transition-colors', pid === p.id ? 'border-primary bg-primary-subtle/50 ring-1 ring-primary' : 'border-line hover:border-line-strong')}>
                      <ProductThumb p={p} /><span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-medium">{p.name}</span><span className="block text-xs text-muted">{p.category} · {p.variants.length} variants</span></span>
                      <span className="text-right"><span className="tabular block text-[13px] font-semibold">{fmtBDT(productPriceOf(p))}</span><span className={cn('block text-[11px]', st === 0 ? 'text-danger' : 'text-muted')}>{st} in stock</span></span>
                    </button>) })}
                  {filtered.length === 0 && <p className="py-8 text-center text-[13px] text-muted">{catalog.length === 0 ? `${business.name} has no products yet.` : 'No products match your search.'}</p>}
                </div>
                {err.product && <p className="text-xs text-danger">{err.product}</p>}
              </div>
            )}
            {step === 2 && product && (
              <div className="space-y-4">
                <div className="flex items-center gap-3 rounded-ui bg-surface-2/60 p-3"><ProductThumb p={product} /><div><div className="text-[13px] font-medium">{product.name}</div><div className="text-xs text-muted">{fmtBDT(productPriceOf(product))}{product.discountPrice && <span className="ml-1.5 line-through">{fmtBDT(product.price)}</span>}</div></div></div>
                {sizes.length > 0 && <div><div className="mb-1.5 text-[12.5px] font-medium">Size</div><div className="flex flex-wrap gap-1.5">{sizes.map((s) => <Chip key={s} on={size === s} disabled={product.variants.filter((v) => v.size === s).every((v) => v.stock === 0)} onClick={() => setSize(s)}>{s}</Chip>)}</div>{err.size && <p className="mt-1 text-xs text-danger">{err.size}</p>}</div>}
                {colors.length > 0 && <div><div className="mb-1.5 text-[12.5px] font-medium">Color</div><div className="flex flex-wrap gap-1.5">{colors.map((c) => <Chip key={c} on={color === c} disabled={product.variants.filter((v) => v.color === c).every((v) => v.stock === 0)} onClick={() => setColor(c)}>{c}</Chip>)}</div>{err.color && <p className="mt-1 text-xs text-danger">{err.color}</p>}</div>}
                <div>
                  <div className="mb-1.5 text-[12.5px] font-medium">Quantity</div>
                  <div className="inline-flex items-center rounded-ui border border-line"><Button variant="ghost" size="icon-sm" aria-label="Decrease" onClick={() => setQty((q) => Math.max(1, q - 1))}><Minus /></Button><span className="tabular w-9 text-center text-[13px] font-medium">{qty}</span><Button variant="ghost" size="icon-sm" aria-label="Increase" onClick={() => setQty((q) => q + 1)}><Plus /></Button></div>
                  {variant && <p className={cn('mt-2 flex items-center gap-1.5 text-xs font-medium', stock === 0 ? 'text-danger' : stock < qty ? 'text-danger' : stock <= 3 ? 'text-warning' : 'text-success')}>{stock < qty ? <TriangleAlert className="size-3.5" /> : <CircleCheck className="size-3.5" />}{stock} available in {business.name} inventory</p>}
                  {err.qty && <p className="mt-1 text-xs text-danger">{err.qty}</p>}
                </div>
              </div>
            )}
            {step === 3 && (
              <div className="space-y-3.5">
                <Field label="Customer name"><Input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></Field>
                <Field label="Customer phone" error={err.phone}><Input value={d.phone} onChange={(e) => setD({ ...d, phone: e.target.value })} inputMode="tel" error={!!err.phone} /></Field>
                <Field label="Delivery address" error={err.address}><Textarea value={d.address} onChange={(e) => setD({ ...d, address: e.target.value })} rows={2} placeholder="House, road, area" /></Field>
                <div className="grid grid-cols-2 gap-3"><Field label="Delivery area"><Select value={d.area} onChange={(e) => setD({ ...d, area: e.target.value })}>{areas.map((a) => <option key={a}>{a}</option>)}</Select></Field><Field label="Courier"><Select value={d.courier} onChange={(e) => setD({ ...d, courier: e.target.value })}><option>Steadfast</option><option>Pathao</option><option>REDX</option></Select></Field></div>
                <p className="flex items-center gap-1.5 text-xs text-muted"><Truck className="size-3.5" />Delivery charge {fmtBDT(delivery)} ({d.area === 'Dhaka' ? 'inside' : 'outside'} Dhaka)</p>
              </div>
            )}
            {step === 4 && (
              <div className="space-y-2">
                {([['COD', 'Cash on Delivery', 'Courier collects payment on arrival', <Banknote key="b" />], ['Online', 'Online Payment', 'bKash, Nagad or card — stays Pending until verified', <CreditCard key="c" />]] as const).map(([v, l, desc, icon]) => (
                  <button key={v} onClick={() => setPay(v)} className={cn('flex w-full cursor-pointer items-start gap-3 rounded-ui border p-3.5 text-left transition-colors [&_svg]:size-4', pay === v ? 'border-primary bg-primary-subtle/50 ring-1 ring-primary' : 'border-line hover:border-line-strong')}><span className={cn('mt-0.5', pay === v ? 'text-primary' : 'text-muted')}>{icon}</span><span><span className="block text-[13px] font-medium">{l}</span><span className="block text-xs text-muted">{desc}</span></span></button>
                ))}
                {pay === 'Online' && <p className="rounded-ui bg-surface-2/60 p-2.5 text-xs text-muted">No payment link is sent in this prototype.</p>}
              </div>
            )}
            {step === 5 && product && variant && (
              <div className="space-y-3">
                <div className="rounded-card border border-line p-4">
                  <div className="flex items-center gap-3"><ProductThumb p={product} /><div className="min-w-0 flex-1"><div className="text-[13px] font-medium">{product.name}</div><div className="text-xs text-muted">{variantLabel(variant)} · Qty {qty}</div></div><div className="tabular text-[13px] font-medium">{fmtBDT(subtotal)}</div></div>
                  <div className="tabular mt-3 space-y-1 border-t border-dashed border-line pt-3 text-[13px]"><div className="flex justify-between text-muted"><span>Delivery ({d.area})</span><span>{fmtBDT(delivery)}</span></div><div className="flex justify-between font-semibold"><span>Total · {pay === 'COD' ? 'Cash on Delivery' : 'Online payment'}</span><span>{fmtBDT(total)}</span></div></div>
                </div>
                <dl className="grid grid-cols-2 gap-2 text-[13px]">{[['Sold via', `${account.name} (${account.platform === 'facebook' ? 'Messenger' : 'Instagram'})`], ['Inventory', business.name], ['Recipient', `${d.name} · ${d.phone}`], ['Courier', `${d.courier} → ${d.address}, ${d.area}`]].map(([l, v]) => <div key={l} className="rounded-ui bg-surface-2/60 p-2.5"><dt className="text-[11px] text-muted">{l}</dt><dd className="font-medium break-words">{v}</dd></div>)}</dl>
              </div>
            )}
          </div>
        )}
      </div>
    </Drawer>
  )
}
