import { useEffect, useMemo, useState } from 'react'
import { Plus, LayoutGrid, List, Upload, X, Package, AlertTriangle, PackageX, Boxes, Banknote, SlidersHorizontal, History, RefreshCw, ArrowDown, ArrowUp, Globe, Check, Download } from 'lucide-react'
import { useStore } from '../store'
import { Badge, Button, Card, CardHeader, Drawer, Field, Input, Modal, PageHeader, ProductThumb, Segmented, Select, Stat, Tabs, Textarea, Toggle, td, th, tr, EmptyState, SearchInput, cap, DemoNote } from '../components/ui'
import { MessengerMark, InstagramMark } from '../components/brand'
import { productPrice, productStock, type Product, type Variant } from '../data/mock'
import { cn, fmtBDT, fmtBDTCompact, fmtNum, timeAgo, uid, sleep } from '../lib/utils'

const categories = ["Women's Wear", "Men's Wear", 'Sarees', 'Footwear', 'Accessories', 'Kids']
const stockTone = (p: Product) => {
  const s = productStock(p)
  return s === 0 ? 'danger' : p.variants.some((v) => v.stock <= p.lowStockAt) ? 'warning' : 'success'
}
const ChannelDots = ({ p }: { p: Product }) => (
  <span className="flex items-center gap-1">
    {p.channels.includes('messenger') && <MessengerMark className="size-3.5" />}
    {p.channels.includes('instagram') && <InstagramMark className="size-3.5" />}
    {p.channels.includes('website') && <span title="NexOps Store" className="grid size-3.5 place-items-center rounded-full bg-primary text-[7px] font-bold text-white">N</span>}
    {p.channels.includes('woocommerce') && <span title="WooCommerce" className="grid size-3.5 place-items-center rounded-full bg-[#7F54B3] text-[7px] font-bold text-white">W</span>}
  </span>
)

export function ProductsPage() {
  const { products, param, navigate, toast } = useStore()
  const [view, setView] = useState<'table' | 'grid'>('table')
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('all')
  const [status, setStatus] = useState<'all' | Product['status']>('all')
  const [editing, setEditing] = useState<Product | 'new' | null>(null)

  useEffect(() => {
    if (param === 'new') setEditing('new')
    else if (param) setEditing(products.find((p) => p.id === param) ?? null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [param])

  const list = useMemo(() => products.filter((p) => (status === 'all' || p.status === status) && (cat === 'all' || p.category === cat) && (p.name + p.sku).toLowerCase().includes(q.toLowerCase())), [products, q, cat, status])

  return (
    <div>
      <PageHeader title="Products" desc={`${products.length} products · one catalog synced to Messenger, Instagram and your website`} actions={<>
        <Button size="sm" icon={<Download />} onClick={() => toast({ title: 'Catalog exported (demo)' })}>Export</Button>
        <Button size="sm" variant="primary" icon={<Plus />} onClick={() => setEditing('new')}>Add product</Button>
      </>} />
      <Card className="overflow-hidden">
        <Tabs className="px-5 pt-2" value={status} onChange={setStatus} options={[{ value: 'all' as const, label: 'All', count: products.length }, ...(['active', 'draft', 'archived'] as const).map((s) => ({ value: s, label: cap(s), count: products.filter((p) => p.status === s).length }))]} />
        <div className="flex flex-wrap items-center gap-2 px-5 py-3">
          <SearchInput value={q} onChange={setQ} placeholder="Search name or SKU" className="w-full sm:w-64" />
          <Select value={cat} onChange={(e) => setCat(e.target.value)} className="w-44" aria-label="Category"><option value="all">All categories</option>{categories.map((c) => <option key={c}>{c}</option>)}</Select>
          <span className="flex-1" />
          <Segmented value={view} onChange={setView} size="sm" options={[{ value: 'table', label: <><List />Table</> }, { value: 'grid', label: <><LayoutGrid />Grid</> }]} />
        </div>
        {list.length === 0 && <EmptyState icon={<Package />} title="No products found" body="Try a different search or add a new product." action={<Button size="sm" variant="primary" icon={<Plus />} onClick={() => setEditing('new')}>Add product</Button>} />}
        {view === 'table' && list.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead><tr><th className={th}>Product</th><th className={th}>SKU</th><th className={th}>Category</th><th className={cn(th, 'text-right')}>Price</th><th className={th}>Stock</th><th className={th}>Status</th><th className={th}>Channels</th><th className={cn(th, 'text-right')}>Sold</th></tr></thead>
              <tbody>
                {list.map((p) => (
                  <tr key={p.id} className={cn(tr, 'cursor-pointer')} onClick={() => setEditing(p)}>
                    <td className={td}><div className="flex items-center gap-3"><ProductThumb p={p} size="sm" /><span className="font-medium">{p.name}</span></div></td>
                    <td className={cn(td, 'font-mono text-xs text-muted')}>{p.sku}</td>
                    <td className={cn(td, 'text-muted')}>{p.category}</td>
                    <td className={cn(td, 'tabular text-right')}>{p.discountPrice ? <><span className="mr-1.5 text-xs text-subtle line-through">{fmtBDT(p.price)}</span><span className="font-medium">{fmtBDT(p.discountPrice)}</span></> : <span className="font-medium">{fmtBDT(p.price)}</span>}</td>
                    <td className={td}><Badge tone={stockTone(p)} dot>{productStock(p)} in {p.variants.length} variants</Badge></td>
                    <td className={td}><Badge tone={p.status === 'active' ? 'success' : 'neutral'}>{cap(p.status)}</Badge></td>
                    <td className={td}><ChannelDots p={p} /></td>
                    <td className={cn(td, 'tabular text-right text-muted')}>{p.sold}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 px-5 pb-5 md:grid-cols-3 xl:grid-cols-5">
            {list.map((p) => (
              <button key={p.id} onClick={() => setEditing(p)} className="group cursor-pointer overflow-hidden rounded-card border border-line bg-surface text-left transition hover:-translate-y-0.5 hover:shadow-pop">
                <div className="relative"><ProductThumb p={p} size="xl" className="!rounded-none" />{p.discountPrice && <Badge tone="danger" className="absolute top-2 left-2">−{Math.round((1 - p.discountPrice / p.price) * 100)}%</Badge>}<span className="absolute top-2 right-2"><ChannelDots p={p} /></span></div>
                <div className="p-3">
                  <div className="truncate text-[13px] font-medium">{p.name}</div>
                  <div className="mt-0.5 flex items-center justify-between"><span className="tabular text-[13px] font-semibold">{fmtBDT(productPrice(p))}</span><Badge tone={stockTone(p)}>{productStock(p)}</Badge></div>
                </div>
              </button>
            ))}
          </div>
        )}
      </Card>
      {editing && <ProductEditor product={editing === 'new' ? null : editing} onClose={() => { setEditing(null); if (param) navigate('products') }} />}
    </div>
  )
}

function ProductEditor({ product, onClose }: { product: Product | null; onClose: () => void }) {
  const { setProducts, toast } = useStore()
  const isNew = !product
  const [f, setF] = useState<Product>(
    product ?? { id: uid('p'), name: '', sku: '', category: "Women's Wear", price: 0, cost: 0, status: 'draft', channels: ['messenger', 'website'], tint: '#5B5FEF', kind: 'shirt', variants: [], sold: 0, inquiries: 0, description: '', lowStockAt: 5 },
  )
  const [sizes, setSizes] = useState<string[]>(() => [...new Set(f.variants.map((v) => v.size!).filter(Boolean))])
  const [colors, setColors] = useState<string[]>(() => [...new Set(f.variants.map((v) => v.color!).filter(Boolean))])
  const [newSize, setNewSize] = useState('')
  const [newColor, setNewColor] = useState('')
  const [err, setErr] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [images, setImages] = useState(product ? 3 : 0)

  // regenerate the variant matrix while preserving existing stock
  useEffect(() => {
    const sz = sizes.length ? sizes : ['Free']
    const cl = colors.length ? colors : ['Default']
    setF((x) => ({
      ...x,
      variants: cl.flatMap((c) => sz.map((s) => x.variants.find((v) => v.color === c && v.size === s) ?? { id: uid('v'), color: c, size: s, stock: 0, sku: `${x.sku || 'SKU'}-${c.slice(0, 2).toUpperCase()}${s}` })),
    }))
  }, [sizes, colors])

  const toggleCh = (c: Product['channels'][number]) => setF((x) => ({ ...x, channels: x.channels.includes(c) ? x.channels.filter((y) => y !== c) : [...x.channels, c] }))
  const save = async (publish?: boolean) => {
    const e: Record<string, string> = {}
    if (!f.name.trim()) e.name = 'Product title is required'
    if (!f.price || f.price <= 0) e.price = 'Enter a price greater than ৳0'
    if (f.discountPrice && f.discountPrice >= f.price) e.discount = 'Discount price must be lower than the regular price'
    if (!f.sku.trim()) e.sku = 'SKU is required for inventory sync'
    setErr(e)
    if (Object.keys(e).length) return
    setSaving(true)
    await sleep(700)
    const next = { ...f, status: publish ? 'active' : f.status } as Product
    setProducts((ps) => (isNew ? [next, ...ps] : ps.map((p) => (p.id === f.id ? next : p))))
    setSaving(false)
    toast({ title: isNew ? 'Product created' : 'Product saved', body: publish ? `Visible on ${next.channels.length} channels (demo)` : undefined })
    onClose()
  }
  return (
    <Drawer open onClose={onClose} width="max-w-3xl" title={isNew ? 'New product' : f.name} subtitle={isNew ? 'Add a product to your synced catalog' : `${f.sku} · ${f.sold} sold`}
      footer={<>
        <span className="mr-auto text-xs text-muted">{f.status === 'active' ? 'Live on selected channels' : 'Draft — not visible to customers'}</span>
        <Button onClick={() => save()} loading={saving}>Save {f.status === 'draft' ? 'draft' : ''}</Button>
        {f.status !== 'active' && <Button variant="primary" onClick={() => save(true)} loading={saving}>Save & publish</Button>}
        {f.status === 'active' && <Button variant="primary" onClick={() => save()} loading={saving}>Save changes</Button>}
      </>}>
      <div className="grid gap-6 p-5 lg:grid-cols-[1fr_240px]">
        <div className="space-y-5">
          <Field label="Product title" error={err.name}><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Indigo Block-Print Kurti" error={!!err.name} /></Field>
          <Field label="Description" hint="Shown on your website and used by AI to answer customer questions."><Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} rows={3} placeholder="Fabric, fit, care instructions…" /></Field>
          <div>
            <div className="mb-1.5 text-[12.5px] font-medium">Images</div>
            <div className="grid grid-cols-4 gap-2">
              {Array.from({ length: images }).map((_, i) => <div key={i} className="relative"><ProductThumb p={f} size="xl" />{i === 0 && <Badge className="absolute bottom-1.5 left-1.5">Cover</Badge>}<button aria-label="Remove image" onClick={() => setImages((n) => n - 1)} className="absolute top-1 right-1 grid size-5 cursor-pointer place-items-center rounded-full bg-surface/90 text-muted hover:text-fg"><X className="size-3" /></button></div>)}
              {images < 4 && <button onClick={() => setImages((n) => n + 1)} className="grid aspect-square cursor-pointer place-items-center rounded-lg border border-dashed border-line-strong text-muted transition-colors hover:border-primary hover:text-primary"><span className="flex flex-col items-center gap-1 text-[11px]"><Upload className="size-4" />Upload</span></button>}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Price (৳)" error={err.price}><Input type="number" value={f.price || ''} onChange={(e) => setF({ ...f, price: Number(e.target.value) })} error={!!err.price} /></Field>
            <Field label="Discount price (৳)" optional error={err.discount}><Input type="number" value={f.discountPrice ?? ''} onChange={(e) => setF({ ...f, discountPrice: e.target.value ? Number(e.target.value) : undefined })} error={!!err.discount} /></Field>
            <Field label="SKU" error={err.sku}><Input value={f.sku} onChange={(e) => setF({ ...f, sku: e.target.value.toUpperCase() })} placeholder="DT-XXX-00" className="font-mono" error={!!err.sku} /></Field>
          </div>
          <div className="space-y-3 rounded-card border border-line p-4">
            <div className="text-[13px] font-semibold">Variants</div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Sizes"><Chips items={sizes} set={setSizes} value={newSize} setValue={setNewSize} placeholder="Add size, press Enter" /></Field>
              <Field label="Colors"><Chips items={colors} set={setColors} value={newColor} setValue={setNewColor} placeholder="Add color, press Enter" /></Field>
            </div>
            <div className="max-h-64 overflow-y-auto rounded-ui border border-line">
              <table className="w-full">
                <thead><tr><th className={th}>Variant</th><th className={th}>SKU</th><th className={cn(th, 'w-28')}>Stock</th></tr></thead>
                <tbody>
                  {f.variants.map((v) => (
                    <tr key={v.id} className="border-t border-line">
                      <td className={cn(td, 'h-10')}>{v.color} / {v.size}</td>
                      <td className={cn(td, 'h-10 font-mono text-xs text-muted')}>{v.sku}</td>
                      <td className={cn(td, 'h-10')}><Input type="number" min={0} value={v.stock} onChange={(e) => setF({ ...f, variants: f.variants.map((x) => (x.id === v.id ? { ...x, stock: Math.max(0, Number(e.target.value)) } : x)) })} className="h-7 w-20" aria-label={`Stock for ${v.color} ${v.size}`} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        <div className="space-y-5">
          <Field label="Status"><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as Product['status'] })}><option value="active">Active</option><option value="draft">Draft</option><option value="archived">Archived</option></Select></Field>
          <Field label="Category"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{categories.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <div>
            <div className="mb-2 text-[12.5px] font-medium">Sales channels</div>
            <div className="space-y-2.5">
              {([['messenger', 'Messenger', <MessengerMark key="m" className="size-4" />], ['instagram', 'Instagram', <InstagramMark key="i" className="size-4" />], ['website', 'NexOps Store', <Globe key="w" className="size-4 text-primary" />], ['woocommerce', 'WooCommerce', <span key="wc" className="grid size-4 place-items-center rounded-full bg-[#7F54B3] text-[8px] font-bold text-white">W</span>]] as const).map(([k, l, icon]) => (
                <div key={k} className="flex items-center gap-2 text-[13px]">{icon}<span className="flex-1">{l}</span><Toggle checked={f.channels.includes(k)} onChange={() => toggleCh(k)} label={`Sell on ${l}`} /></div>
              ))}
            </div>
          </div>
          <div className="rounded-ui border border-line p-3">
            <div className="mb-2 text-[12.5px] font-medium">Inventory settings</div>
            <Field label="Low-stock alert at" hint="Per variant"><Input type="number" value={f.lowStockAt} onChange={(e) => setF({ ...f, lowStockAt: Number(e.target.value) })} /></Field>
            <div className="mt-3 flex items-center justify-between text-[13px]">Sync stock across channels<Toggle checked onChange={() => toast({ title: 'Stock sync is required for multi-channel selling', tone: 'info' })} label="Sync stock" /></div>
          </div>
          <div className="rounded-ui bg-surface-2/60 p-3 text-xs">
            <div className="mb-1 font-medium">Website publication</div>
            <div className="flex items-center gap-1.5 text-muted">{f.status === 'active' && f.channels.includes('website') ? <><Check className="size-3.5 text-success" />Published to dhakathreads.nexops.store</> : 'Not published to website'}</div>
          </div>
        </div>
      </div>
    </Drawer>
  )
}

function Chips({ items, set, value, setValue, placeholder }: { items: string[]; set: (v: string[]) => void; value: string; setValue: (v: string) => void; placeholder: string }) {
  return (
    <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-ui border border-line px-2 py-1.5 focus-within:border-primary">
      {items.map((s) => <span key={s} className="inline-flex h-6 items-center gap-1 rounded-md bg-surface-2 pr-1 pl-2 text-xs font-medium">{s}<button aria-label={`Remove ${s}`} className="cursor-pointer text-subtle hover:text-fg" onClick={() => set(items.filter((x) => x !== s))}><X className="size-3" /></button></span>)}
      <input value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ',') && value.trim()) { e.preventDefault(); if (!items.includes(value.trim())) set([...items, value.trim()]); setValue('') } }} placeholder={placeholder} className="min-w-20 flex-1 bg-transparent text-[13px] outline-none placeholder:text-subtle" aria-label={placeholder} />
    </div>
  )
}

/* ---------------- Inventory ---------------- */
export function InventoryPage() {
  const { products, stockMoves, adjustStock, toast, navigate, integrations } = useStore()
  const [filter, setFilter] = useState<'all' | 'low' | 'out'>('all')
  const [q, setQ] = useState('')
  const [adj, setAdj] = useState<{ p: Product; v: Variant } | null>(null)
  const [syncing, setSyncing] = useState(false)
  const rows = products.flatMap((p) => p.variants.map((v) => ({ p, v })))
  const low = rows.filter(({ p, v }) => v.stock > 0 && v.stock <= p.lowStockAt)
  const out = rows.filter(({ v }) => v.stock === 0)
  const value = rows.reduce((a, { p, v }) => a + p.cost * v.stock, 0)
  const list = rows.filter(({ p, v }) => (filter === 'all' || (filter === 'low' ? v.stock > 0 && v.stock <= p.lowStockAt : v.stock === 0)) && `${p.name} ${v.sku} ${v.color} ${v.size}`.toLowerCase().includes(q.toLowerCase()))
  const woo = integrations.find((i) => i.id === 'woocommerce')!

  return (
    <div>
      <PageHeader title="Inventory" desc="One stock count shared by every channel you sell on." actions={<Button size="sm" icon={<RefreshCw className={syncing ? 'animate-spin' : ''} />} onClick={async () => { setSyncing(true); await sleep(1200); setSyncing(false); toast({ title: 'Inventory synced', body: 'All channels show the same stock (demo).' }) }}>Sync now</Button>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Total SKUs" value={fmtNum(rows.length)} icon={<Boxes />} foot={`${products.length} products`} />
        <Stat label="Low-stock items" value={low.length} icon={<AlertTriangle />} foot="at or below threshold" />
        <Stat label="Out-of-stock variants" value={out.length} icon={<PackageX />} foot="unavailable to customers" />
        <Stat label="Inventory valuation" value={fmtBDTCompact(value)} icon={<Banknote />} foot="at cost price" />
      </div>

      <Card className="mt-4 p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
          <div className="lg:w-72">
            <div className="text-sm font-semibold">Synchronized inventory</div>
            <p className="mt-1 text-xs text-muted">When a customer orders on any channel, stock is reserved once in NexOps and every channel updates.</p>
          </div>
          <div className="flex flex-1 items-center justify-center gap-2 overflow-x-auto py-2 sm:gap-4">
            {[{ l: 'Messenger', i: <MessengerMark className="size-5" />, ok: true }, { l: 'Instagram', i: <InstagramMark className="size-5" />, ok: true }].map((c) => <SyncNode key={c.l} {...c} />)}
            <div className="flex flex-col items-center"><div className="h-px w-8 bg-gradient-to-r from-line to-primary sm:w-14" /></div>
            <div className="grid size-16 shrink-0 place-items-center rounded-2xl bg-primary text-white shadow-pop"><div className="text-center"><Boxes className="mx-auto size-5" /><div className="mt-0.5 text-[10px] font-semibold">NexOps</div></div></div>
            <div className="flex flex-col items-center"><div className="h-px w-8 bg-gradient-to-r from-primary to-line sm:w-14" /></div>
            <SyncNode l="NexOps Store" i={<Globe className="size-5 text-primary" />} ok />
            <SyncNode l="WooCommerce" i={<span className="grid size-5 place-items-center rounded-full bg-[#7F54B3] text-[9px] font-bold text-white">W</span>} ok={woo.status === 'connected'} onClick={() => navigate('integrations', 'woocommerce')} />
          </div>
        </div>
      </Card>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="overflow-hidden xl:col-span-2">
          <div className="flex flex-wrap items-center gap-2 px-5 pt-4 pb-3">
            <Segmented value={filter} onChange={setFilter} size="sm" options={[{ value: 'all', label: 'All', count: rows.length }, { value: 'low', label: 'Low', count: low.length }, { value: 'out', label: 'Out', count: out.length }]} />
            <span className="flex-1" />
            <SearchInput value={q} onChange={setQ} placeholder="Search variants" className="w-full sm:w-56" />
          </div>
          <div className="max-h-[520px] overflow-auto">
            <table className="w-full">
              <thead><tr><th className={th}>Product</th><th className={th}>Variant</th><th className={th}>SKU</th><th className={th}>Available</th><th className={th}><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {list.map(({ p, v }) => (
                  <tr key={v.id} className={tr}>
                    <td className={td}><div className="flex items-center gap-2.5"><ProductThumb p={p} size="sm" /><span className="max-w-48 truncate font-medium">{p.name}</span></div></td>
                    <td className={cn(td, 'text-muted')}>{v.color} / {v.size}</td>
                    <td className={cn(td, 'font-mono text-xs text-muted')}>{v.sku}</td>
                    <td className={td}>
                      <div className="flex items-center gap-2">
                        <span className={cn('tabular w-6 font-semibold', v.stock === 0 ? 'text-danger' : v.stock <= p.lowStockAt ? 'text-warning' : '')}>{v.stock}</span>
                        <div className="h-1.5 w-20 overflow-hidden rounded-full bg-surface-2"><div className={cn('h-full rounded-full', v.stock === 0 ? 'bg-danger' : v.stock <= p.lowStockAt ? 'bg-warning' : 'bg-success')} style={{ width: `${Math.min(100, (v.stock / 40) * 100)}%` }} /></div>
                      </div>
                    </td>
                    <td className={cn(td, 'text-right')}><Button size="xs" icon={<SlidersHorizontal />} onClick={() => setAdj({ p, v })}>Adjust</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {list.length === 0 && <EmptyState icon={<Boxes />} title="Nothing here" body="No variants match this filter." />}
          </div>
        </Card>
        <Card>
          <CardHeader title="Recent stock changes" icon={<History />} desc="Inventory history" />
          <ul className="space-y-1 px-3 pb-3">
            {stockMoves.slice(0, 9).map((m) => {
              const p = products.find((x) => x.id === m.productId)!
              return (
                <li key={m.id} className="flex items-start gap-3 rounded-ui px-2 py-2">
                  <span className={cn('mt-0.5 grid size-6 shrink-0 place-items-center rounded-md [&_svg]:size-3.5', m.delta > 0 ? 'bg-success-subtle text-success' : 'bg-danger-subtle text-danger')}>{m.delta > 0 ? <ArrowUp /> : <ArrowDown />}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-medium">{p.name}</span><span className="block text-[11.5px] text-muted">{m.variant} · {m.reason}</span><span className="block text-[11px] text-subtle">{m.by} · {timeAgo(m.at)} ago</span></span>
                  <span className={cn('tabular text-[13px] font-semibold', m.delta > 0 ? 'text-success' : 'text-danger')}>{m.delta > 0 ? '+' : ''}{m.delta}</span>
                </li>
              )
            })}
          </ul>
        </Card>
      </div>
      {adj && <AdjustDialog p={adj.p} v={adj.v} onClose={() => setAdj(null)} onSave={(d, r) => { adjustStock(adj.p.id, adj.v.id, d, r); toast({ title: 'Stock adjusted', body: `${adj.p.name} (${adj.v.color} / ${adj.v.size}) ${d > 0 ? '+' : ''}${d} · synced to all channels` }); setAdj(null) }} />}
    </div>
  )
}
const SyncNode = ({ l, i, ok, onClick }: { l: string; i: React.ReactNode; ok: boolean; onClick?: () => void }) => (
  <button onClick={onClick} className="flex shrink-0 cursor-pointer flex-col items-center gap-1.5">
    <span className={cn('grid size-11 place-items-center rounded-xl border bg-surface', ok ? 'border-line' : 'border-dashed border-line-strong opacity-60')}>{i}</span>
    <span className="text-[11px] font-medium">{l}</span>
    <span className={cn('text-[10px]', ok ? 'text-success' : 'text-muted')}>{ok ? 'In sync' : 'Not connected'}</span>
  </button>
)

function AdjustDialog({ p, v, onClose, onSave }: { p: Product; v: Variant; onClose: () => void; onSave: (delta: number, reason: string) => void }) {
  const [type, setType] = useState<'add' | 'remove' | 'set'>('add')
  const [qty, setQty] = useState(10)
  const [reason, setReason] = useState('Restock from supplier')
  const delta = type === 'add' ? qty : type === 'remove' ? -qty : qty - v.stock
  const after = Math.max(0, v.stock + delta)
  return (
    <Modal open onClose={onClose} size="sm" title="Adjust stock" desc={`${p.name} · ${v.color} / ${v.size}`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={delta === 0 || qty < 0} onClick={() => onSave(delta, reason)}>Save adjustment</Button></>}>
      <div className="space-y-4">
        <Segmented value={type} onChange={setType} options={[{ value: 'add', label: 'Add' }, { value: 'remove', label: 'Remove' }, { value: 'set', label: 'Set to' }]} className="flex w-full [&>button]:flex-1 [&>button]:justify-center" />
        <Field label={type === 'set' ? 'New quantity' : 'Quantity'}><Input type="number" min={0} value={qty} onChange={(e) => setQty(Math.max(0, Number(e.target.value)))} autoFocus /></Field>
        <Field label="Reason">
          <Select value={reason} onChange={(e) => setReason(e.target.value)}>
            {['Restock from supplier', 'Customer return', 'Damaged in storage', 'Stock count correction', 'Gift / sample'].map((r) => <option key={r}>{r}</option>)}
          </Select>
        </Field>
        <div className="flex items-center justify-between rounded-ui bg-surface-2 px-3 py-2.5 text-[13px]"><span className="text-muted">Current → new</span><span className="tabular font-semibold">{v.stock} → <span className={after === 0 ? 'text-danger' : after <= p.lowStockAt ? 'text-warning' : 'text-success'}>{after}</span></span></div>
        <DemoNote>The new count will be pushed to Messenger, your NexOps Store and any connected website.</DemoNote>
      </div>
    </Modal>
  )
}
