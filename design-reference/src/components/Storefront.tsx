import { useState } from 'react'
import { ShoppingBag, Search, ChevronLeft, Truck, ShieldCheck, RotateCcw, Minus, Plus, Check, Package, Star, Headphones, Laptop, Smartphone, Watch, Home, Sparkles } from 'lucide-react'
import { useStore } from '../store'
import type { StoreConfig } from '../store'
import { productPrice, type Product, type Order } from '../data/mock'
import { ProductThumb } from './ui'
import { cn, fmtBDT, sleep } from '../lib/utils'
import hero from '../assets/store-hero.jpg'

type View = { v: 'home' } | { v: 'list'; cat?: string } | { v: 'product'; id: string } | { v: 'cart' } | { v: 'checkout' } | { v: 'done'; id: string } | { v: 'track'; id?: string }
type CartLine = { productId: string; variant: string; qty: number }

const templateCopy = {
  fashion: { font: 'font-serif', radius: 'rounded-none', cats: ["Women's Wear", "Men's Wear", 'Sarees', 'Accessories'] },
  electronics: { font: 'font-sans', radius: 'rounded-xl', cats: ['Audio', 'Phones', 'Laptops', 'Wearables'] },
  general: { font: 'font-sans', radius: 'rounded-2xl', cats: ['Home', 'Fashion', 'Beauty', 'Gadgets'] },
}
const elecIcons = [Headphones, Smartphone, Laptop, Watch]

export function Storefront({ cfg, mobile, selected, onSelect }: { cfg: StoreConfig; mobile?: boolean; selected?: string; onSelect?: (id: string) => void }) {
  const { products, addOrder, customers, setCustomers, orders } = useStore()
  const [view, setView] = useState<View>({ v: 'home' })
  const [cart, setCart] = useState<CartLine[]>([])
  const [form, setForm] = useState({ name: '', phone: '', address: '', city: 'Dhaka', pay: cfg.cod ? 'COD' : 'bKash' })
  const [err, setErr] = useState('')
  const [placing, setPlacing] = useState(false)
  const [trackQ, setTrackQ] = useState('')
  const t = templateCopy[cfg.template]
  const live = products.filter((p) => p.status === 'active' && p.channels.includes('website'))
  const accent = cfg.accent
  const sub = cart.reduce((a, l) => a + productPrice(products.find((p) => p.id === l.productId)!) * l.qty, 0)
  const ship = form.city === 'Dhaka' ? cfg.deliveryDhaka : cfg.deliveryOutside
  const count = cart.reduce((a, l) => a + l.qty, 0)
  const sec = (id: string) => cfg.sections.find((s) => s.id === id)
  const editable = (id: string) =>
    onSelect ? cn('relative cursor-pointer outline-offset-[-2px] transition-[outline]', selected === id ? 'outline-2 outline-[#5B5FEF]' : 'hover:outline-2 hover:outline-[#5B5FEF]/40 hover:outline-dashed') : ''

  const place = async () => {
    if (!form.name || !/^01\d{9}$/.test(form.phone) || form.address.length < 6) return setErr('Please enter your name, an 11-digit mobile number (01XXXXXXXXX) and full address.')
    setErr('')
    setPlacing(true)
    await sleep(1000)
    const cid = `c${customers.length + 1}`
    setCustomers((cs) => [...cs, { id: cid, name: form.name, phone: form.phone.replace(/(\d{5})(\d{3})(\d{3})/, '$1-•••-$3'), email: '', city: form.city, area: '', tags: ['Website buyer'], status: 'new', assignee: 'u4', joined: new Date().toISOString(), notes: [], hue: 150 }])
    const id = `NX-${10521 + orders.length - 38}`
    const o: Order = {
      id, customerId: cid, source: 'website',
      items: cart.map((l) => ({ productId: l.productId, variant: l.variant, qty: l.qty, price: productPrice(products.find((p) => p.id === l.productId)!) })),
      discount: 0, delivery: ship, payment: form.pay === 'COD' ? 'cod' : 'pending', method: form.pay as Order['method'], status: 'pending', date: new Date().toISOString(),
      assignee: 'u4', address: `${form.address}, ${form.city}`, notes: [], timeline: [{ status: 'Order placed', at: new Date().toISOString(), by: 'Website checkout' }],
    }
    addOrder(o)
    setCart([])
    setPlacing(false)
    setView({ v: 'done', id })
  }

  const Card = ({ p }: { p: Product }) => (
    <button onClick={() => setView({ v: 'product', id: p.id })} className="group cursor-pointer text-left">
      <div className={cn('relative overflow-hidden', t.radius === 'rounded-none' ? '' : 'rounded-xl')}>
        <ProductThumb p={p} size="xl" className={cn('!rounded-none transition-transform duration-500 group-hover:scale-[1.03]', cfg.template === 'fashion' && '!aspect-[4/5]')} />
        {p.discountPrice && <span className="absolute top-2 left-2 px-1.5 py-0.5 text-[10px] font-semibold text-white" style={{ background: accent }}>SALE</span>}
      </div>
      <div className="mt-2 text-[12.5px] leading-snug">{p.name}</div>
      <div className="mt-0.5 flex items-center gap-1.5 text-[12.5px]"><span className="font-semibold">{fmtBDT(productPrice(p))}</span>{p.discountPrice && <span className="text-[11px] text-neutral-400 line-through">{fmtBDT(p.price)}</span>}</div>
    </button>
  )

  const grid = mobile ? 'grid-cols-2' : 'grid-cols-4'
  return (
    <div className={cn('min-h-full bg-white text-neutral-900', t.font === 'font-serif' ? '[&_h1]:font-serif [&_h2]:font-serif' : '')} style={{ colorScheme: 'light' }}>
      {/* header */}
      <div className="py-1.5 text-center text-[11px] text-white" style={{ background: accent }}>Free delivery inside Dhaka on orders over ৳3,000 · Cash on Delivery available</div>
      <header className={cn('sticky top-0 z-10 flex items-center gap-4 border-b border-neutral-200 bg-white/95 backdrop-blur', mobile ? 'px-4 py-3' : 'px-8 py-4')}>
        <button onClick={() => setView({ v: 'home' })} className="cursor-pointer text-[17px] font-semibold tracking-tight" style={{ fontFamily: cfg.template === 'fashion' ? 'Georgia, serif' : undefined }}>{cfg.name}</button>
        {!mobile && <nav className="flex gap-5 text-[13px] text-neutral-600">{t.cats.slice(0, 3).map((c) => <button key={c} className="cursor-pointer hover:text-neutral-900" onClick={() => setView({ v: 'list', cat: c })}>{c}</button>)}<button className="cursor-pointer hover:text-neutral-900" onClick={() => setView({ v: 'track' })}>Track order</button></nav>}
        <span className="flex-1" />
        <Search className="size-4 text-neutral-500" />
        <button onClick={() => setView({ v: 'cart' })} className="relative cursor-pointer" aria-label="Cart"><ShoppingBag className="size-5" />{count > 0 && <span className="absolute -top-1.5 -right-2 grid size-4 place-items-center rounded-full text-[9px] font-bold text-white" style={{ background: accent }}>{count}</span>}</button>
      </header>

      {view.v === 'home' && (
        <>
          {sec('hero')?.visible && (
            <section onClick={() => onSelect?.('hero')} className={cn(editable('hero'))}>
              {cfg.template === 'fashion' ? (
                <div className={cn('relative overflow-hidden', mobile ? 'h-[340px]' : 'h-[440px]')}>
                  <img src={hero} alt="Model wearing an indigo block-print kurti" className="absolute inset-0 h-full w-full object-cover object-[70%_center]" />
                  <div className="absolute inset-0 bg-gradient-to-r from-[#f6f1ea] via-[#f6f1ea]/70 to-transparent" />
                  <div className={cn('relative flex h-full max-w-md flex-col justify-center', mobile ? 'px-5' : 'px-12')}>
                    <span className="text-[11px] font-medium tracking-[0.2em] text-neutral-500 uppercase">New season · Handcrafted</span>
                    <h1 className={cn('mt-3 leading-[1.05] font-medium', mobile ? 'text-3xl' : 'text-5xl')}>{cfg.heroTitle}</h1>
                    <p className="mt-3 text-[13px] text-neutral-600">{cfg.heroSubtitle}</p>
                    <button onClick={(e) => { e.stopPropagation(); setView({ v: 'list' }) }} className="mt-6 w-fit cursor-pointer px-6 py-3 text-[13px] font-medium text-white" style={{ background: accent }}>Shop the collection</button>
                  </div>
                </div>
              ) : (
                <div className={cn('relative overflow-hidden', mobile ? 'px-5 py-12' : 'px-12 py-20')} style={{ background: `linear-gradient(135deg, ${accent}, ${accent}cc 55%, #0f172a)` }}>
                  <div className="absolute -top-20 -right-20 size-80 rounded-full bg-white/10 blur-2xl" />
                  <div className="relative max-w-lg text-white">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[11px]"><Sparkles className="size-3" />{cfg.template === 'electronics' ? '1-year official warranty' : 'Everything for every day'}</span>
                    <h1 className={cn('mt-4 leading-tight font-semibold', mobile ? 'text-3xl' : 'text-[44px]')}>{cfg.heroTitle}</h1>
                    <p className="mt-3 text-[13px] text-white/80">{cfg.heroSubtitle}</p>
                    <button onClick={(e) => { e.stopPropagation(); setView({ v: 'list' }) }} className={cn('mt-6 cursor-pointer bg-white px-6 py-3 text-[13px] font-semibold', t.radius)} style={{ color: accent }}>Shop now</button>
                  </div>
                </div>
              )}
            </section>
          )}
          {sec('cats')?.visible && (
            <section onClick={() => onSelect?.('cats')} className={cn(mobile ? 'px-4 py-8' : 'px-8 py-12', editable('cats'))}>
              <h2 className="mb-4 text-xl font-medium">Shop by category</h2>
              <div className={cn('grid gap-3', mobile ? 'grid-cols-2' : 'grid-cols-4')}>
                {t.cats.map((c, i) => {
                  const Icon = cfg.template === 'electronics' ? elecIcons[i] : cfg.template === 'general' ? [Home, ShoppingBag, Sparkles, Smartphone][i] : null
                  return (
                    <button key={c} onClick={(e) => { e.stopPropagation(); setView({ v: 'list', cat: c }) }} className={cn('group flex aspect-[4/3] cursor-pointer flex-col justify-end p-4 text-left', t.radius)} style={{ background: `${[accent, '#C7A16B', '#B4335A', '#7C6F9B'][i]}18` }}>
                      {Icon && <Icon className="mb-auto size-6" style={{ color: accent }} />}
                      <span className="text-[13px] font-medium">{c}</span><span className="text-[11px] text-neutral-500 group-hover:underline">Explore →</span>
                    </button>
                  )
                })}
              </div>
            </section>
          )}
          {sec('feat')?.visible && (
            <section onClick={() => onSelect?.('feat')} className={cn(mobile ? 'px-4 pb-8' : 'px-8 pb-12', editable('feat'))}>
              <div className="mb-4 flex items-end justify-between"><h2 className="text-xl font-medium">Bestsellers</h2><button onClick={(e) => { e.stopPropagation(); setView({ v: 'list' }) }} className="cursor-pointer text-[12px] underline underline-offset-4">View all</button></div>
              <div className={cn('grid gap-x-4 gap-y-6', grid)}>{live.slice(0, mobile ? 4 : 8).map((p) => <Card key={p.id} p={p} />)}</div>
            </section>
          )}
          {sec('trust')?.visible && (
            <section onClick={() => onSelect?.('trust')} className={cn('grid gap-4 border-y border-neutral-200 bg-neutral-50', mobile ? 'grid-cols-1 px-4 py-6' : 'grid-cols-3 px-8 py-8', editable('trust'))}>
              {[[Truck, 'Nationwide delivery', '1–3 days via Steadfast & Pathao'], [ShieldCheck, 'Cash on Delivery', 'Pay when you receive'], [RotateCcw, '7-day exchange', 'Easy size exchange']].map(([I, a, b]) => { const Icon = I as typeof Truck; return <div key={a as string} className="flex items-center gap-3"><Icon className="size-5" style={{ color: accent }} /><div><div className="text-[13px] font-medium">{a as string}</div><div className="text-[11.5px] text-neutral-500">{b as string}</div></div></div> })}
            </section>
          )}
          {sec('news')?.visible && (
            <section onClick={() => onSelect?.('news')} className={cn('text-center', mobile ? 'px-4 py-10' : 'px-8 py-14', editable('news'))}>
              <h2 className="text-xl font-medium">Get early access to new drops</h2>
              <div className="mx-auto mt-4 flex max-w-sm gap-2"><input className="h-10 flex-1 border border-neutral-300 px-3 text-[13px]" placeholder="Your email" /><button className="px-4 text-[13px] text-white" style={{ background: accent }}>Join</button></div>
            </section>
          )}
          <footer className={cn('text-[11.5px] text-neutral-500', mobile ? 'px-4 py-6' : 'px-8 py-8')}>© {new Date().getFullYear()} {cfg.name} · {cfg.subdomain}.nexops.store · Powered by NexOps AI</footer>
        </>
      )}

      {view.v === 'list' && (
        <section className={cn(mobile ? 'px-4 py-6' : 'px-8 py-10')}>
          <Back onClick={() => setView({ v: 'home' })} />
          <h1 className="mt-2 text-2xl font-medium">{view.cat ?? 'All products'}</h1>
          <div className="mt-1 text-[12px] text-neutral-500">{live.filter((p) => !view.cat || p.category === view.cat || cfg.template !== 'fashion').length} products</div>
          <div className={cn('mt-6 grid gap-x-4 gap-y-6', grid)}>{live.filter((p) => !view.cat || p.category === view.cat || cfg.template !== 'fashion').map((p) => <Card key={p.id} p={p} />)}</div>
        </section>
      )}

      {view.v === 'product' && <ProductDetail p={products.find((p) => p.id === view.id)!} mobile={mobile} accent={accent} onBack={() => setView({ v: 'list' })} onAdd={(variant, qty) => { setCart((c) => { const ex = c.find((l) => l.productId === view.id && l.variant === variant); return ex ? c.map((l) => (l === ex ? { ...l, qty: l.qty + qty } : l)) : [...c, { productId: view.id, variant, qty }] }); setView({ v: 'cart' }) }} />}

      {view.v === 'cart' && (
        <section className={cn('mx-auto max-w-2xl', mobile ? 'px-4 py-6' : 'px-8 py-10')}>
          <Back onClick={() => setView({ v: 'list' })} label="Continue shopping" />
          <h1 className="mt-2 text-2xl font-medium">Your bag</h1>
          {cart.length === 0 ? <p className="mt-6 text-[13px] text-neutral-500">Your bag is empty.</p> : (
            <>
              <ul className="mt-6 divide-y divide-neutral-200 border-y border-neutral-200">
                {cart.map((l, i) => { const p = products.find((x) => x.id === l.productId)!; return (
                  <li key={i} className="flex items-center gap-3 py-3"><ProductThumb p={p} size="lg" className="!rounded-none" /><div className="min-w-0 flex-1"><div className="text-[13px]">{p.name}</div><div className="text-[11.5px] text-neutral-500">{l.variant}</div></div>
                    <div className="flex items-center border border-neutral-300"><button className="grid size-7 cursor-pointer place-items-center" aria-label="Decrease" onClick={() => setCart((c) => c.map((x, j) => (j === i ? { ...x, qty: Math.max(1, x.qty - 1) } : x)))}><Minus className="size-3" /></button><span className="w-6 text-center text-[12px]">{l.qty}</span><button className="grid size-7 cursor-pointer place-items-center" aria-label="Increase" onClick={() => setCart((c) => c.map((x, j) => (j === i ? { ...x, qty: x.qty + 1 } : x)))}><Plus className="size-3" /></button></div>
                    <div className="w-20 text-right text-[13px] font-medium">{fmtBDT(productPrice(p) * l.qty)}</div></li>) })}
              </ul>
              <div className="mt-4 flex justify-between text-[14px]"><span>Subtotal</span><span className="font-semibold">{fmtBDT(sub)}</span></div>
              <button onClick={() => setView({ v: 'checkout' })} className={cn('mt-5 w-full cursor-pointer py-3 text-[13px] font-medium text-white', t.radius)} style={{ background: accent }}>Checkout</button>
            </>
          )}
        </section>
      )}

      {view.v === 'checkout' && (
        <section className={cn('mx-auto grid max-w-4xl gap-8', mobile ? 'px-4 py-6' : 'grid-cols-[1fr_300px] px-8 py-10')}>
          <div>
            <Back onClick={() => setView({ v: 'cart' })} label="Back to bag" />
            <h1 className="mt-2 text-2xl font-medium">Checkout</h1>
            <div className="mt-5 space-y-3">
              {([['name', 'Full name', 'text'], ['phone', 'Mobile number (01XXXXXXXXX)', 'tel'], ['address', 'Full address (house, road, area)', 'text']] as const).map(([k, l, type]) => (
                <input key={k} type={type} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} placeholder={l} aria-label={l} className="h-11 w-full border border-neutral-300 px-3 text-[13px] outline-none focus:border-neutral-900" />
              ))}
              <select value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} aria-label="City" className="h-11 w-full border border-neutral-300 bg-white px-3 text-[13px]">{['Dhaka', 'Chattogram', 'Sylhet', 'Rajshahi', 'Khulna', 'Gazipur'].map((c) => <option key={c}>{c}</option>)}</select>
              <div className="pt-2 text-[13px] font-medium">Payment</div>
              {[cfg.cod && ['COD', 'Cash on Delivery'], cfg.online && ['bKash', 'bKash'], cfg.online && ['SSLCOMMERZ', 'Card / Online banking']].filter(Boolean).map((x) => { const [v, l] = x as string[]; return (
                <label key={v} className={cn('flex cursor-pointer items-center gap-3 border px-3 py-3 text-[13px]', form.pay === v ? 'border-neutral-900' : 'border-neutral-300')}><input type="radio" checked={form.pay === v} onChange={() => setForm({ ...form, pay: v })} />{l}</label>) })}
              {err && <p className="text-[12px] text-red-600">{err}</p>}
            </div>
          </div>
          <div className="h-fit bg-neutral-50 p-5">
            <div className="text-[13px] font-medium">Order summary</div>
            {cart.map((l, i) => { const p = products.find((x) => x.id === l.productId)!; return <div key={i} className="mt-2 flex justify-between text-[12.5px]"><span className="truncate pr-2">{l.qty}× {p.name}</span><span>{fmtBDT(productPrice(p) * l.qty)}</span></div> })}
            <div className="mt-3 space-y-1 border-t border-neutral-200 pt-3 text-[12.5px]"><div className="flex justify-between text-neutral-500"><span>Delivery</span><span>{fmtBDT(ship)}</span></div><div className="flex justify-between text-[14px] font-semibold"><span>Total</span><span>{fmtBDT(sub + ship)}</span></div></div>
            <button disabled={placing || !cart.length} onClick={place} className={cn('mt-4 w-full cursor-pointer py-3 text-[13px] font-medium text-white disabled:opacity-60', t.radius)} style={{ background: accent }}>{placing ? 'Placing order…' : 'Place order'}</button>
            <p className="mt-2 text-center text-[10.5px] text-neutral-400">Demo checkout — no payment is taken.</p>
          </div>
        </section>
      )}

      {view.v === 'done' && (
        <section className="mx-auto max-w-md px-6 py-16 text-center">
          <div className="mx-auto grid size-14 place-items-center rounded-full text-white" style={{ background: accent }}><Check className="size-7" /></div>
          <h1 className="mt-5 text-2xl font-medium">Thank you, {form.name.split(' ')[0]}!</h1>
          <p className="mt-2 text-[13px] text-neutral-600">Your order <span className="font-semibold">{view.id}</span> has been placed. We’ll call you to confirm shortly.</p>
          <p className="mt-1 text-[11.5px] text-neutral-400">This demo order now appears in NexOps → Orders.</p>
          <div className="mt-6 flex justify-center gap-2"><button onClick={() => setView({ v: 'track', id: view.id })} className="cursor-pointer border border-neutral-900 px-5 py-2.5 text-[13px]">Track order</button><button onClick={() => setView({ v: 'home' })} className="cursor-pointer px-5 py-2.5 text-[13px] text-white" style={{ background: accent }}>Continue shopping</button></div>
        </section>
      )}

      {view.v === 'track' && (() => {
        const o = orders.find((x) => x.id.toLowerCase() === (view.id ?? trackQ).toLowerCase().trim())
        return (
          <section className={cn('mx-auto max-w-lg', mobile ? 'px-4 py-6' : 'px-8 py-12')}>
            <h1 className="text-2xl font-medium">Track your order</h1>
            <div className="mt-4 flex gap-2"><input value={view.id ?? trackQ} onChange={(e) => { setTrackQ(e.target.value); setView({ v: 'track' }) }} placeholder="Order ID, e.g. NX-10512" className="h-11 flex-1 border border-neutral-300 px-3 text-[13px]" aria-label="Order ID" /></div>
            {o ? (
              <ol className="mt-6 space-y-4 border-l-2 border-neutral-200 pl-5">
                {['Order placed', 'Confirmed', 'Shipped', 'Delivered'].map((s, i) => { const reached = ({ pending: 1, confirmed: 2, processing: 2, shipped: 3, delivered: 4, cancelled: 1, returned: 4 } as const)[o.status] > i; return (
                  <li key={s} className="relative"><span className="absolute top-0.5 -left-[27px] size-3 rounded-full ring-4 ring-white" style={{ background: reached ? accent : '#d4d4d4' }} /><div className={cn('text-[13px] font-medium', !reached && 'text-neutral-400')}>{s}</div></li>) })}
              </ol>
            ) : (view.id ?? trackQ).length > 3 ? <p className="mt-4 flex items-center gap-2 text-[13px] text-neutral-500"><Package className="size-4" />No order found with that ID.</p> : null}
          </section>
        )
      })()}
    </div>
  )
}

const Back = ({ onClick, label = 'Back' }: { onClick: () => void; label?: string }) => <button onClick={onClick} className="flex cursor-pointer items-center gap-1 text-[12px] text-neutral-500 hover:text-neutral-900"><ChevronLeft className="size-3.5" />{label}</button>

function ProductDetail({ p, mobile, accent, onBack, onAdd }: { p: Product; mobile?: boolean; accent: string; onBack: () => void; onAdd: (variant: string, qty: number) => void }) {
  const colors = [...new Set(p.variants.map((v) => v.color!))]
  const sizes = [...new Set(p.variants.map((v) => v.size!))]
  const [color, setColor] = useState(colors[0])
  const [size, setSize] = useState<string>()
  const v = p.variants.find((x) => x.color === color && x.size === size)
  return (
    <section className={cn(mobile ? 'px-4 py-6' : 'grid grid-cols-2 gap-10 px-8 py-10')}>
      <div><Back onClick={onBack} /><ProductThumb p={p} size="xl" className="mt-3 !aspect-[4/5] !rounded-none" /></div>
      <div className={mobile ? 'mt-5' : 'pt-8'}>
        <div className="text-[11px] tracking-[0.15em] text-neutral-500 uppercase">{p.category}</div>
        <h1 className="mt-2 text-3xl leading-tight font-medium">{p.name}</h1>
        <div className="mt-2 flex items-center gap-1 text-[12px] text-neutral-500">{[0, 1, 2, 3, 4].map((i) => <Star key={i} className="size-3.5 fill-amber-400 text-amber-400" />)}<span className="ml-1">4.8 · {p.sold} sold</span></div>
        <div className="mt-4 flex items-baseline gap-2"><span className="text-xl font-semibold">{fmtBDT(productPrice(p))}</span>{p.discountPrice && <span className="text-[13px] text-neutral-400 line-through">{fmtBDT(p.price)}</span>}</div>
        <p className="mt-4 text-[13px] leading-relaxed text-neutral-600">{p.description || 'Thoughtfully made with breathable fabric for everyday comfort.'}</p>
        <div className="mt-5 text-[12px] font-medium">Color: <span className="font-normal text-neutral-500">{color}</span></div>
        <div className="mt-2 flex gap-2">{colors.map((c) => <button key={c} onClick={() => setColor(c)} className={cn('cursor-pointer border px-3 py-1.5 text-[12px]', color === c ? 'border-neutral-900' : 'border-neutral-300')}>{c}</button>)}</div>
        <div className="mt-4 text-[12px] font-medium">Size</div>
        <div className="mt-2 flex flex-wrap gap-2">{sizes.map((s) => { const st = p.variants.find((x) => x.color === color && x.size === s)?.stock ?? 0; return <button key={s} disabled={!st} onClick={() => setSize(s)} className={cn('min-w-11 cursor-pointer border px-3 py-2 text-[12px] disabled:cursor-not-allowed disabled:text-neutral-300 disabled:line-through', size === s ? 'border-neutral-900 bg-neutral-900 text-white' : 'border-neutral-300')}>{s}</button> })}</div>
        {v && v.stock <= 5 && <p className="mt-2 text-[12px] text-amber-600">Only {v.stock} left</p>}
        <button disabled={!v} onClick={() => v && onAdd(`${color} / ${size}`, 1)} className="mt-6 w-full cursor-pointer py-3.5 text-[13px] font-medium text-white disabled:opacity-40" style={{ background: accent }}>{v ? 'Add to bag' : 'Select a size'}</button>
        <div className="mt-4 space-y-1.5 text-[12px] text-neutral-500"><div className="flex items-center gap-2"><Truck className="size-3.5" />Delivery in 1–3 days · ৳70 inside Dhaka</div><div className="flex items-center gap-2"><ShieldCheck className="size-3.5" />Cash on Delivery available</div></div>
      </div>
    </section>
  )
}
