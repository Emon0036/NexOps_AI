import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Monitor, Smartphone, Eye, Rocket, LayoutTemplate, Check, Globe, Upload, Palette, ArrowUp, ArrowDown, EyeOff, X, Loader2, ExternalLink, Truck, CreditCard, Package, Layers, Type, CircleCheck, Circle, Copy } from 'lucide-react'
import { useStore, type StoreConfig } from '../store'
import { Badge, Button, Card, CardHeader, Confirm, Field, Input, PageHeader, Segmented, Stat, Textarea, Toggle, Progress, DemoNote, Select } from '../components/ui'
import { Storefront } from '../components/Storefront'
import { cn, sleep } from '../lib/utils'
import hero from '../assets/store-hero.jpg'

const templates: { id: StoreConfig['template']; name: string; desc: string; accent: string; title: string; subtitle: string }[] = [
  { id: 'fashion', name: 'Atelier — Fashion', desc: 'Editorial imagery, serif headings, generous whitespace.', accent: '#3B3F9E', title: 'Handcrafted for everyday Dhaka', subtitle: 'Block-printed kurtis, fine cotton panjabis and Jamdani — delivered nationwide with Cash on Delivery.' },
  { id: 'electronics', name: 'Circuit — Electronics', desc: 'Bold hero, spec-forward cards, warranty badges.', accent: '#0EA5E9', title: 'Gadgets you can trust', subtitle: 'Official warranty, EMI on cards and same-day delivery in Dhaka.' },
  { id: 'general', name: 'Bazar — General store', desc: 'Friendly rounded UI for wide catalogs.', accent: '#16A34A', title: 'Everything you need, delivered', subtitle: 'Daily essentials, home goods and more — Cash on Delivery across Bangladesh.' },
]
const swatches = ['#3B3F9E', '#5B5FEF', '#0F172A', '#B4335A', '#0EA5E9', '#16A34A', '#C2410C', '#7C3AED']

function TemplateMini({ id, accent }: { id: StoreConfig['template']; accent: string }) {
  return (
    <div className="aspect-[16/10] overflow-hidden rounded-t-[11px] border-b border-line bg-white">
      <div className="flex items-center gap-1 border-b border-neutral-100 px-2 py-1.5"><span className="h-1.5 w-8 rounded bg-neutral-800" /><span className="flex-1" /><span className="h-1 w-4 rounded bg-neutral-200" /><span className="h-1 w-4 rounded bg-neutral-200" /></div>
      {id === 'fashion' ? (
        <div className="relative h-[46%]"><img src={hero} alt="" className="absolute inset-0 h-full w-full object-cover object-right" /><div className="absolute inset-0 bg-gradient-to-r from-[#f6f1ea] to-transparent" /><div className="relative space-y-1 p-2.5"><span className="block h-2 w-16 rounded-sm bg-neutral-800" /><span className="block h-1 w-12 rounded-sm bg-neutral-400" /><span className="mt-1.5 block h-2 w-8" style={{ background: accent }} /></div></div>
      ) : (
        <div className="h-[46%] space-y-1 p-2.5" style={{ background: `linear-gradient(135deg, ${accent}, #0f172a)` }}><span className="block h-2 w-16 rounded-sm bg-white" /><span className="block h-1 w-12 rounded-sm bg-white/60" /><span className={cn('mt-1.5 block h-2 w-8 bg-white', id === 'general' ? 'rounded-full' : 'rounded')} /></div>
      )}
      <div className="grid grid-cols-4 gap-1.5 p-2">{[0, 1, 2, 3].map((i) => <div key={i}><div className={cn('aspect-square', id === 'fashion' ? '' : id === 'general' ? 'rounded-lg' : 'rounded')} style={{ background: `${accent}${['22', '33', '1a', '2a'][i]}` }} /><div className="mt-1 h-1 w-3/4 rounded bg-neutral-200" /></div>)}</div>
    </div>
  )
}

export function StorePreview({ onClose }: { onClose: () => void }) {
  const { store } = useStore()
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop')
  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col bg-surface-2">
      <div className="flex h-12 shrink-0 items-center gap-3 border-b border-line bg-surface px-4">
        <Badge tone="warning">Preview</Badge>
        <span className="hidden truncate font-mono text-xs text-muted sm:inline">https://{store.subdomain}.nexops.store</span>
        <span className="flex-1" />
        <Segmented value={device} onChange={setDevice} size="sm" options={[{ value: 'desktop', label: <><Monitor />Desktop</> }, { value: 'mobile', label: <><Smartphone />Mobile</> }]} />
        <Button size="sm" variant="ghost" icon={<X />} onClick={onClose}>Close</Button>
      </div>
      <div className="flex-1 overflow-auto p-4 md:p-6">
        <div className={cn('mx-auto overflow-hidden rounded-xl border border-line bg-white shadow-pop transition-all', device === 'mobile' ? 'w-[390px]' : 'max-w-[1240px]')}>
          <Storefront cfg={store} mobile={device === 'mobile'} />
        </div>
      </div>
    </div>,
    document.body,
  )
}

function usePublish() {
  const { store, setStore, toast } = useStore()
  const [busy, setBusy] = useState(false)
  const publish = async () => {
    setBusy(true)
    await sleep(1600)
    setStore((s) => ({ ...s, published: true }))
    setBusy(false)
    toast({ title: 'Store published (demo)', body: `${store.subdomain}.nexops.store is a simulated address — nothing was deployed.` })
  }
  return { busy, publish }
}

export function MyWebsitePage() {
  const { store, setStore, products, navigate, toast } = useStore()
  const [preview, setPreview] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [domain, setDomain] = useState('')
  const [dns, setDns] = useState<'idle' | 'checking' | 'pending'>('idle')
  const { busy, publish } = usePublish()
  const webProducts = products.filter((p) => p.status === 'active' && p.channels.includes('website')).length
  const checklist = [
    { l: 'Choose a template', done: true, go: () => document.getElementById('templates')?.scrollIntoView({ behavior: 'smooth' }) },
    { l: 'Upload logo & brand colors', done: store.accent !== '#3B3F9E' || store.name !== 'Dhaka Threads', go: () => navigate('builder') },
    { l: `Add products (${webProducts} on website)`, done: webProducts > 0, go: () => navigate('products') },
    { l: 'Configure checkout', done: store.cod || store.online, go: () => document.getElementById('checkout')?.scrollIntoView({ behavior: 'smooth' }) },
    { l: 'Set delivery charges', done: true, go: () => document.getElementById('checkout')?.scrollIntoView({ behavior: 'smooth' }) },
    { l: 'Publish your store', done: store.published, go: () => setConfirm(true) },
  ]
  const done = checklist.filter((c) => c.done).length

  return (
    <div>
      <PageHeader title="My Website" desc={<span className="flex items-center gap-2"><Globe className="size-3.5" /><span className="font-mono">{store.subdomain}.nexops.store</span><Badge tone={store.published ? 'success' : 'warning'} dot>{store.published ? 'Published' : 'Draft'}</Badge></span>}
        actions={<><Button size="sm" icon={<Eye />} onClick={() => setPreview(true)}>Preview store</Button><Button size="sm" icon={<LayoutTemplate />} onClick={() => navigate('builder')}>Open builder</Button><Button size="sm" variant="primary" icon={<Rocket />} loading={busy} onClick={() => setConfirm(true)}>{store.published ? 'Republish' : 'Publish'}</Button></>} />

      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <Card className="overflow-hidden">
          <div className="relative h-56 overflow-hidden border-b border-line bg-surface-2 md:h-72">
            <div className="pointer-events-none absolute top-4 left-1/2 w-[1200px] origin-top -translate-x-1/2 scale-[0.5] md:scale-[0.62]"><div className="overflow-hidden rounded-xl border border-line bg-white shadow-pop"><Storefront cfg={store} /></div></div>
            <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-surface to-transparent" />
            <Button size="sm" className="absolute right-4 bottom-4" icon={<Eye />} onClick={() => setPreview(true)}>Open full preview</Button>
          </div>
          <div className="grid grid-cols-2 gap-px bg-line md:grid-cols-4">
            {[['Visits (7d)', store.published ? '2,481' : '—'], ['Conversion', store.published ? '2.7%' : '—'], ['Live products', String(webProducts)], ['Website orders', store.published ? '38' : '0']].map(([l, v]) => <div key={l} className="bg-surface p-4"><div className="text-xs text-muted">{l}</div><div className="tabular mt-1 text-lg font-semibold">{v}</div></div>)}
          </div>
        </Card>
        <Card>
          <CardHeader title="Launch checklist" desc={`${done} of ${checklist.length} complete`} />
          <div className="px-5"><Progress value={(done / checklist.length) * 100} /></div>
          <ul className="p-3">
            {checklist.map((c) => (
              <li key={c.l}><button onClick={c.go} className="flex w-full cursor-pointer items-center gap-3 rounded-ui px-2 py-2 text-left text-[13px] hover:bg-surface-2">{c.done ? <CircleCheck className="size-4 text-success" /> : <Circle className="size-4 text-subtle" />}<span className={cn('flex-1', c.done && 'text-muted line-through decoration-line-strong')}>{c.l}</span></button></li>
            ))}
          </ul>
        </Card>
      </div>

      <h2 id="templates" className="mt-8 mb-3 text-title font-semibold">Templates</h2>
      <div className="grid gap-3 md:grid-cols-3">
        {templates.map((t) => (
          <button key={t.id} onClick={() => { setStore((s) => ({ ...s, template: t.id, accent: t.accent, heroTitle: t.title, heroSubtitle: t.subtitle })); toast({ title: `${t.name} applied`, body: 'Your products and settings were kept.' }) }} className={cn('cursor-pointer overflow-hidden rounded-card border bg-surface text-left transition', store.template === t.id ? 'border-primary ring-2 ring-primary/20' : 'border-line hover:border-line-strong')}>
            <TemplateMini id={t.id} accent={t.accent} />
            <div className="flex items-start gap-2 p-3.5"><div className="flex-1"><div className="text-[13px] font-semibold">{t.name}</div><div className="mt-0.5 text-xs text-muted">{t.desc}</div></div>{store.template === t.id && <Badge tone="primary"><Check className="size-3" />Active</Badge>}</div>
          </button>
        ))}
      </div>

      <div id="checkout" className="mt-8 grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader title="Checkout" icon={<CreditCard />} desc="Payment options shown to customers" />
          <div className="space-y-3 px-5 pb-5">
            <div className="flex items-center justify-between text-[13px]"><span>Cash on Delivery</span><Toggle checked={store.cod} onChange={(v) => setStore((s) => ({ ...s, cod: v }))} label="Cash on Delivery" /></div>
            <div className="flex items-center justify-between text-[13px]"><span>Online payment (bKash, cards)</span><Toggle checked={store.online} onChange={(v) => setStore((s) => ({ ...s, online: v }))} label="Online payment" /></div>
            {!store.cod && !store.online && <p className="text-xs text-danger">Enable at least one payment option.</p>}
            <Button size="xs" variant="ghost" className="-ml-2" onClick={() => navigate('payments')}>Manage gateways →</Button>
          </div>
        </Card>
        <Card>
          <CardHeader title="Delivery" icon={<Truck />} desc="Charges applied at checkout" />
          <div className="grid grid-cols-2 gap-3 px-5 pb-5">
            <Field label="Inside Dhaka (৳)"><Input type="number" value={store.deliveryDhaka} onChange={(e) => setStore((s) => ({ ...s, deliveryDhaka: Number(e.target.value) }))} /></Field>
            <Field label="Outside Dhaka (৳)"><Input type="number" value={store.deliveryOutside} onChange={(e) => setStore((s) => ({ ...s, deliveryOutside: Number(e.target.value) }))} /></Field>
          </div>
        </Card>
        <Card>
          <CardHeader title="Domain" icon={<Globe />} desc="NexOps subdomain or your own domain" />
          <div className="space-y-3 px-5 pb-5">
            <Field label="NexOps subdomain"><div className="flex items-center rounded-ui border border-line focus-within:border-primary"><input value={store.subdomain} onChange={(e) => setStore((s) => ({ ...s, subdomain: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') }))} className="h-9 min-w-0 flex-1 bg-transparent px-3 text-[13px] outline-none" aria-label="Subdomain" /><span className="pr-3 text-xs text-muted">.nexops.store</span></div></Field>
            <Field label="Custom domain" optional><div className="flex gap-1.5"><Input value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="shop.dhakathreads.com" /><Button disabled={!domain.includes('.')} loading={dns === 'checking'} onClick={async () => { setDns('checking'); await sleep(1200); setDns('pending') }}>Connect</Button></div></Field>
            {dns === 'pending' && <div className="rounded-ui bg-surface-2 p-2.5 text-xs"><div className="mb-1 font-medium">Add this DNS record</div><div className="flex items-center gap-2 font-mono text-[11px]">CNAME  {domain.split('.')[0]}  →  stores.nexops.app<button aria-label="Copy" className="cursor-pointer text-muted"><Copy className="size-3" /></button></div><div className="mt-1.5 text-warning">Waiting for DNS verification (simulated)</div></div>}
          </div>
        </Card>
      </div>
      {preview && <StorePreview onClose={() => setPreview(false)} />}
      <Confirm open={confirm} onClose={() => setConfirm(false)} title="Publish your store?" body={`Your store will be marked as published at ${store.subdomain}.nexops.store. In this prototype publishing is simulated — no website is deployed.`} confirmLabel="Publish" onConfirm={publish} />
    </div>
  )
}

export function BuilderPage() {
  const { store, setStore, navigate } = useStore()
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop')
  const [panel, setPanel] = useState<'sections' | 'theme' | 'pages'>('sections')
  const [sel, setSel] = useState('hero')
  const [preview, setPreview] = useState(false)
  const [saved, setSaved] = useState(true)
  const [confirm, setConfirm] = useState(false)
  const { busy, publish } = usePublish()
  const up = (p: Partial<StoreConfig>) => { setStore((s) => ({ ...s, ...p })); setSaved(false) }
  const move = (i: number, d: number) => { const s = [...store.sections]; const [x] = s.splice(i, 1); s.splice(i + d, 0, x); up({ sections: s }) }
  const section = store.sections.find((s) => s.id === sel)

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-surface px-4">
        <span className="text-[13px] font-semibold">{store.name}</span><Badge tone={store.published ? 'success' : 'warning'}>{store.published ? 'Published' : 'Draft'}</Badge>
        <span className="hidden text-xs text-muted sm:inline">{saved ? 'All changes saved' : 'Unsaved changes'}</span>
        <span className="flex-1" />
        <Segmented value={device} onChange={setDevice} size="sm" options={[{ value: 'desktop', label: <Monitor aria-label="Desktop" /> }, { value: 'mobile', label: <Smartphone aria-label="Mobile" /> }]} />
        <Button size="sm" variant="ghost" icon={<Eye />} onClick={() => setPreview(true)} className="hidden sm:inline-flex">Preview</Button>
        <Button size="sm" disabled={saved} onClick={async () => { await sleep(400); setSaved(true) }}>Save</Button>
        <Button size="sm" variant="primary" icon={<Rocket />} loading={busy} onClick={() => setConfirm(true)}>Publish</Button>
      </div>
      <div className="flex min-h-0 flex-1">
        {/* Left */}
        <aside className="hidden w-64 shrink-0 flex-col border-r border-line bg-surface md:flex">
          <div className="p-3"><Segmented value={panel} onChange={setPanel} size="sm" className="flex w-full [&>button]:flex-1 [&>button]:justify-center" options={[{ value: 'pages', label: 'Pages' }, { value: 'sections', label: 'Sections' }, { value: 'theme', label: 'Theme' }]} /></div>
          <div className="flex-1 overflow-y-auto px-3 pb-3">
            {panel === 'pages' && ['Home', 'Shop', 'Product', 'Cart', 'Checkout', 'Order tracking'].map((p, i) => <div key={p} className={cn('flex items-center gap-2 rounded-ui px-2.5 py-2 text-[13px]', i === 0 ? 'bg-surface-2 font-medium' : 'text-muted')}><Layers className="size-3.5" />{p}{i === 0 && <span className="ml-auto text-[11px] text-subtle">Editing</span>}</div>)}
            {panel === 'sections' && (
              <>
                <div className="mb-1.5 px-1 text-[11px] font-medium tracking-wide text-subtle uppercase">Home page</div>
                {store.sections.map((s, i) => (
                  <div key={s.id} onClick={() => setSel(s.id)} className={cn('group flex cursor-pointer items-center gap-2 rounded-ui border px-2.5 py-2 text-[13px] transition-colors', sel === s.id ? 'border-primary bg-primary-subtle/50' : 'border-transparent hover:bg-surface-2', !s.visible && 'opacity-50')}>
                    <span className="flex-1 truncate">{s.label}</span>
                    <span className="flex opacity-0 group-hover:opacity-100">
                      <button aria-label="Move up" disabled={i === 0} onClick={(e) => { e.stopPropagation(); move(i, -1) }} className="cursor-pointer p-0.5 text-muted hover:text-fg disabled:opacity-30"><ArrowUp className="size-3.5" /></button>
                      <button aria-label="Move down" disabled={i === store.sections.length - 1} onClick={(e) => { e.stopPropagation(); move(i, 1) }} className="cursor-pointer p-0.5 text-muted hover:text-fg disabled:opacity-30"><ArrowDown className="size-3.5" /></button>
                    </span>
                    <button aria-label={s.visible ? 'Hide section' : 'Show section'} onClick={(e) => { e.stopPropagation(); up({ sections: store.sections.map((x) => (x.id === s.id ? { ...x, visible: !x.visible } : x)) }) }} className="cursor-pointer text-muted hover:text-fg">{s.visible ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}</button>
                  </div>
                ))}
                <div className="mt-4 mb-1.5 px-1 text-[11px] font-medium tracking-wide text-subtle uppercase">Components</div>
                <div className="grid grid-cols-2 gap-1.5">{['Banner', 'Testimonials', 'FAQ', 'Video', 'Instagram feed', 'Countdown'].map((c) => <button key={c} onClick={() => { up({ sections: [...store.sections, { id: c + Date.now(), type: 'custom', label: c, visible: false }] }) }} className="cursor-pointer rounded-ui border border-dashed border-line-strong px-2 py-2 text-[11.5px] text-muted hover:border-primary hover:text-primary">+ {c}</button>)}</div>
              </>
            )}
            {panel === 'theme' && (
              <div className="space-y-4">
                <Field label="Template"><Select value={store.template} onChange={(e) => { const t = templates.find((x) => x.id === e.target.value)!; up({ template: t.id, accent: t.accent, heroTitle: t.title, heroSubtitle: t.subtitle }) }}>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>
                <div><div className="mb-2 flex items-center gap-1.5 text-[12.5px] font-medium"><Palette className="size-3.5" />Brand color</div><div className="grid grid-cols-4 gap-2">{swatches.map((c) => <button key={c} aria-label={`Color ${c}`} onClick={() => up({ accent: c })} className={cn('grid aspect-square cursor-pointer place-items-center rounded-lg', store.accent === c && 'ring-2 ring-fg ring-offset-2 ring-offset-surface')} style={{ background: c }}>{store.accent === c && <Check className="size-4 text-white" />}</button>)}</div></div>
                <Field label="Store name"><Input value={store.name} onChange={(e) => up({ name: e.target.value })} /></Field>
                <div><div className="mb-2 text-[12.5px] font-medium">Logo</div><button className="flex h-16 w-full cursor-pointer items-center justify-center gap-2 rounded-ui border border-dashed border-line-strong text-xs text-muted hover:border-primary hover:text-primary"><Upload className="size-4" />Upload logo (PNG, SVG)</button></div>
              </div>
            )}
          </div>
        </aside>
        {/* Canvas */}
        <div className="min-w-0 flex-1 overflow-auto bg-surface-2 p-4 md:p-6">
          <div className={cn('mx-auto overflow-hidden rounded-xl border border-line bg-white shadow-pop transition-all duration-300', device === 'mobile' ? 'w-[390px]' : 'max-w-[1100px]')}>
            <Storefront key={device} cfg={store} mobile={device === 'mobile'} selected={sel} onSelect={setSel} />
          </div>
        </div>
        {/* Right */}
        <aside className="hidden w-72 shrink-0 overflow-y-auto border-l border-line bg-surface lg:block">
          <div className="border-b border-line px-4 py-3"><div className="text-[11px] text-muted">Selected element</div><div className="text-[13px] font-semibold">{section?.label ?? 'None'}</div></div>
          {section && (
            <div className="space-y-4 p-4">
              <div className="flex items-center justify-between text-[13px]"><span>Visible</span><Toggle checked={section.visible} onChange={(v) => up({ sections: store.sections.map((x) => (x.id === section.id ? { ...x, visible: v } : x)) })} label="Section visible" /></div>
              {section.id === 'hero' && (
                <>
                  <Field label="Headline"><Textarea value={store.heroTitle} onChange={(e) => up({ heroTitle: e.target.value })} rows={2} /></Field>
                  <Field label="Subheading"><Textarea value={store.heroSubtitle} onChange={(e) => up({ heroSubtitle: e.target.value })} rows={3} /></Field>
                  <Field label="Button link"><Select defaultValue="shop"><option value="shop">All products</option><option>Women's Wear</option><option>Sarees</option></Select></Field>
                </>
              )}
              {section.id === 'feat' && <><Field label="Products shown"><Select defaultValue="best"><option value="best">Bestsellers (auto)</option><option>Newest</option><option>Manual selection</option></Select></Field><Button size="sm" icon={<Package />} onClick={() => navigate('products')}>Manage website products</Button></>}
              {section.id === 'cats' && <Field label="Layout"><Segmented value="grid" onChange={() => {}} size="sm" options={[{ value: 'grid', label: 'Grid' }, { value: 'carousel', label: 'Carousel' }]} /></Field>}
              <div><div className="mb-2 flex items-center gap-1.5 text-[12.5px] font-medium"><Type className="size-3.5" />Spacing</div><Segmented value="md" onChange={() => {}} size="sm" options={[{ value: 'sm', label: 'Compact' }, { value: 'md', label: 'Default' }, { value: 'lg', label: 'Airy' }]} /></div>
              <DemoNote>Click any section in the preview to edit it.</DemoNote>
            </div>
          )}
        </aside>
      </div>
      {preview && <StorePreview onClose={() => setPreview(false)} />}
      <Confirm open={confirm} onClose={() => setConfirm(false)} title="Publish changes?" body="Publishing is simulated in this prototype — nothing is deployed to the internet." confirmLabel="Publish" onConfirm={() => { setSaved(true); publish() }} />
    </div>
  )
}
