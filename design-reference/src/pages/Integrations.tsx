import { useEffect, useState } from 'react'
import { RefreshCw, Settings2, Check, Loader2, AlertTriangle, ArrowRight, Package, ShoppingCart, Clock, XCircle, Globe, Lock, CircleCheck, Plug } from 'lucide-react'
import { useStore } from '../store'
import { Badge, Button, Card, CardHeader, Field, Input, Modal, PageHeader, Progress, Segmented, Stepper, Toggle, DemoNote } from '../components/ui'
import { ProviderTile, FacebookMark, InstagramMark, MessengerMark } from '../components/brand'
import { GatewayStatus } from './Payments'
import type { Integration } from '../data/mock'
import { cn, sleep, timeAgo } from '../lib/utils'

const brandIcon = (i: Integration) =>
  i.id === 'messenger' ? <span className="grid size-10 place-items-center rounded-[10px] border border-line bg-surface"><MessengerMark className="size-6" /></span>
  : i.id === 'instagram' ? <span className="grid size-10 place-items-center rounded-[10px] border border-line bg-surface"><InstagramMark className="size-6" /></span>
  : <ProviderTile label={i.label} color={i.color} />

export default function IntegrationsPage() {
  const { integrations, setIntegrations, param, toast } = useStore()
  const [cat, setCat] = useState<'All' | Integration['category']>('All')
  const [woo, setWoo] = useState(false)
  const [fb, setFb] = useState(false)
  const [syncState, setSyncState] = useState({ products: 0, orders: 0, pending: 3, failed: 1, last: '' })
  useEffect(() => { if (param === 'woocommerce') setWoo(true) }, [param])
  const set = (id: string, p: Partial<Integration>) => setIntegrations((is) => is.map((x) => (x.id === id ? { ...x, ...p } : x)))
  const wooI = integrations.find((i) => i.id === 'woocommerce')!

  const connect = async (i: Integration) => {
    if (i.id === 'woocommerce') return setWoo(true)
    if (i.id === 'messenger' || i.id === 'instagram') return setFb(true)
    set(i.id, { status: 'connecting' })
    await sleep(1500)
    const fail = i.id === 'shopify'
    set(i.id, fail ? { status: 'failed' } : { status: 'connected', lastSync: new Date().toISOString() })
    toast(fail ? { title: `${i.name} connection failed`, body: 'Store URL could not be reached (simulated). Try again.', tone: 'error' } : { title: `${i.name} connected (sandbox)` })
  }
  const list = integrations.filter((i) => cat === 'All' || i.category === cat)

  return (
    <div>
      <PageHeader title="Integrations" desc="Connect channels, stores, payment gateways and couriers. All connections in this prototype are simulated." />
      <Segmented value={cat} onChange={setCat} size="sm" className="mb-4" options={(['All', 'Channels', 'Commerce', 'Payments', 'Couriers'] as const).map((c) => ({ value: c, label: c, count: c === 'All' ? integrations.length : integrations.filter((i) => i.category === c).length }))} />
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {list.map((i) => (
          <Card key={i.id} className="flex flex-col p-4 transition-colors hover:border-line-strong">
            <div className="flex items-start gap-3">
              {brandIcon(i)}
              <div className="min-w-0 flex-1"><div className="flex items-center gap-2"><span className="text-[13.5px] font-semibold">{i.name}</span></div><div className="mt-0.5 text-xs text-muted">{i.category}</div></div>
              <GatewayStatus s={i.status} />
            </div>
            <p className="mt-3 flex-1 text-[13px] text-muted">{i.desc}</p>
            <div className="mt-4 flex items-center justify-between border-t border-line pt-3">
              <span className="flex items-center gap-1 text-[11.5px] text-subtle"><Clock className="size-3" />{i.lastSync ? `Synced ${timeAgo(i.lastSync)} ago` : 'Never synced'}</span>
              {i.status === 'connected' ? (
                <div className="flex gap-1.5">
                  <Button size="xs" variant="ghost" icon={<RefreshCw />} onClick={async () => { set(i.id, { status: 'connecting' }); await sleep(900); set(i.id, { status: 'connected', lastSync: new Date().toISOString() }); toast({ title: `${i.name} synced` }) }}>Sync</Button>
                  <Button size="xs" icon={<Settings2 />} onClick={() => (i.id === 'woocommerce' ? setWoo(true) : toast({ title: `${i.name} settings`, body: 'Advanced configuration is simulated.', tone: 'info' }))}>Configure</Button>
                </div>
              ) : (
                <Button size="xs" variant={i.status === 'failed' ? 'secondary' : 'primary'} loading={i.status === 'connecting'} onClick={() => connect(i)}>{i.status === 'failed' ? 'Retry' : 'Connect'}</Button>
              )}
            </div>
          </Card>
        ))}
      </div>

      {wooI.status === 'connected' && (
        <Card className="mt-4">
          <CardHeader title="WooCommerce sync monitor" desc="dhakathreads.com · two-way sync" icon={<Plug />} action={<Button size="xs" icon={<RefreshCw />} onClick={async () => { setSyncState((s) => ({ ...s, pending: 0 })); await sleep(800); setSyncState((s) => ({ ...s, last: new Date().toISOString() })); toast({ title: 'Sync complete' }) }}>Sync now</Button>} />
          <div className="grid grid-cols-2 gap-px border-t border-line bg-line md:grid-cols-5">
            {[['Imported products', syncState.products, <Package key="p" />], ['Imported orders', syncState.orders, <ShoppingCart key="o" />], ['Last successful sync', syncState.last ? `${timeAgo(syncState.last)} ago` : 'just now', <CircleCheck key="c" />], ['Pending updates', syncState.pending, <Clock key="cl" />], ['Failed operations', syncState.failed, <XCircle key="x" />]].map(([l, v, ic]) => (
              <div key={String(l)} className="bg-surface p-4"><div className="flex items-center gap-1.5 text-[11.5px] text-muted [&_svg]:size-3.5">{ic}{l}</div><div className="tabular mt-1 text-lg font-semibold">{v}</div></div>
            ))}
          </div>
          {syncState.failed > 0 && <div className="flex items-center gap-2 border-t border-line px-5 py-3 text-[13px]"><AlertTriangle className="size-4 text-warning" /><span className="flex-1">1 product failed: <span className="font-medium">“Silk Scarf Bundle”</span> — missing SKU.</span><Button size="xs" onClick={() => setSyncState((s) => ({ ...s, failed: 0, products: s.products + 1 }))}>Retry</Button></div>}
        </Card>
      )}

      {woo && <WooWizard onClose={() => setWoo(false)} onDone={(p, o) => { set('woocommerce', { status: 'connected', lastSync: new Date().toISOString() }); setSyncState({ products: p, orders: o, pending: 3, failed: 1, last: new Date().toISOString() }) }} />}
      {fb && <FacebookConnect onClose={() => setFb(false)} />}
    </div>
  )
}

const WSTEPS = ['Website', 'API keys', 'Test', 'Preferences', 'Authority', 'Sync', 'Result']
function WooWizard({ onClose, onDone }: { onClose: () => void; onDone: (products: number, orders: number) => void }) {
  const { toast } = useStore()
  const [step, setStep] = useState(0)
  const [url, setUrl] = useState('https://')
  const [key, setKey] = useState('')
  const [secret, setSecret] = useState('')
  const [test, setTest] = useState<'idle' | 'testing' | 'ok' | 'fail'>('idle')
  const [prefs, setPrefs] = useState({ products: true, orders: true, customers: true, inventory: true })
  const [authority, setAuthority] = useState<'nexops' | 'woo'>('nexops')
  const [progress, setProgress] = useState(0)
  const urlOk = /^https?:\/\/[^\s.]+\.[^\s]+$/.test(url)

  const runTest = async () => {
    setTest('testing')
    await sleep(1400)
    setTest(key.startsWith('ck_') && secret.startsWith('cs_') ? 'ok' : 'fail')
  }
  const runSync = async () => {
    setStep(5)
    for (let p = 0; p <= 100; p += 5) {
      setProgress(p)
      await sleep(70)
    }
    await sleep(250)
    setStep(6)
  }
  const footer = (() => {
    const back = step > 0 && step < 5 && <Button onClick={() => setStep((s) => s - 1)}>Back</Button>
    if (step === 0) return <><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!urlOk} onClick={() => setStep(1)}>Continue<ArrowRight /></Button></>
    if (step === 1) return <>{back}<Button variant="primary" disabled={!key || !secret} onClick={() => { setStep(2); runTest() }}>Test connection</Button></>
    if (step === 2) return <>{back}{test === 'fail' && <Button onClick={runTest}>Retry</Button>}<Button variant="primary" disabled={test !== 'ok'} onClick={() => setStep(3)}>Continue<ArrowRight /></Button></>
    if (step === 3) return <>{back}<Button variant="primary" onClick={() => setStep(4)}>Continue<ArrowRight /></Button></>
    if (step === 4) return <>{back}<Button variant="primary" onClick={runSync}>Start initial sync</Button></>
    if (step === 6) return <Button variant="primary" onClick={() => { onDone(48, 126); onClose(); toast({ title: 'WooCommerce connected', body: '48 products and 126 orders imported (demo).' }) }}>Finish</Button>
    return null
  })()
  return (
    <Modal open onClose={onClose} size="lg" title="Connect WooCommerce" desc={<Stepper steps={WSTEPS} current={step} className="mt-3" />} footer={footer}>
      <div className="min-h-[260px]">
        {step === 0 && <div className="space-y-4"><div className="flex items-center gap-3"><ProviderTile label="Woo" color="#7F54B3" /><div className="text-[13px]"><div className="font-medium">Link your WooCommerce store</div><div className="text-xs text-muted">Requires WooCommerce 6.0+ with REST API enabled.</div></div></div><Field label="Website URL" error={url.length > 8 && !urlOk ? 'Enter a valid URL like https://yourstore.com' : undefined}><Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://yourstore.com" /></Field></div>}
        {step === 1 && <div className="space-y-4"><p className="text-[13px] text-muted">In WordPress go to WooCommerce → Settings → Advanced → REST API and create a key with Read/Write access.</p><Field label="Consumer key" hint="Starts with ck_"><Input value={key} onChange={(e) => setKey(e.target.value)} placeholder="ck_xxxxxxxxxxxxxxxxxxxxxxxx" className="font-mono" /></Field><Field label="Consumer secret" hint="Starts with cs_"><Input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="cs_xxxxxxxxxxxxxxxxxxxxxxxx" className="font-mono" /></Field><DemoNote><Lock className="mr-1 inline size-3" />Use placeholder keys (e.g. ck_demo / cs_demo). Nothing is transmitted.</DemoNote></div>}
        {step === 2 && (
          <div className="py-8 text-center">
            {test === 'testing' && <><Loader2 className="mx-auto size-8 animate-spin text-primary" /><div className="mt-3 font-medium">Testing connection to {url.replace(/^https?:\/\//, '')}…</div></>}
            {test === 'ok' && <><div className="mx-auto grid size-12 place-items-center rounded-full bg-success-subtle text-success"><Check className="size-6" /></div><div className="mt-3 font-medium">Connection successful</div><p className="text-[13px] text-muted">Found 48 products, 126 orders and 210 customers (simulated).</p></>}
            {test === 'fail' && <><div className="mx-auto grid size-12 place-items-center rounded-full bg-danger-subtle text-danger"><AlertTriangle className="size-6" /></div><div className="mt-3 font-medium">Authentication failed</div><p className="text-[13px] text-muted">Keys must start with ck_ and cs_. Go back to correct them or retry.</p></>}
          </div>
        )}
        {step === 3 && (
          <div className="space-y-2">
            {([['products', 'Products & variants', 'Import catalog, images and prices'], ['orders', 'Orders', 'Website orders appear in NexOps Orders'], ['customers', 'Customers', 'Merge with existing NexOps customers'], ['inventory', 'Inventory', 'Keep stock counts aligned in real time']] as const).map(([k, l, d]) => (
              <div key={k} className="flex items-center justify-between rounded-ui border border-line p-3"><div><div className="text-[13px] font-medium">{l}</div><div className="text-xs text-muted">{d}</div></div><Toggle checked={prefs[k]} onChange={(v) => setPrefs({ ...prefs, [k]: v })} label={l} /></div>
            ))}
          </div>
        )}
        {step === 4 && (
          <div className="space-y-3">
            <p className="text-[13px] text-muted">Choose which system is the source of truth when stock counts disagree.</p>
            {([['nexops', 'NexOps is the authority (recommended)', 'Messenger, Instagram and your NexOps Store also sell from this stock, so NexOps should decide.'], ['woo', 'WooCommerce is the authority', 'NexOps will mirror WooCommerce stock. Messenger orders still reserve stock first.']] as const).map(([v, l, d]) => (
              <button key={v} onClick={() => setAuthority(v)} className={cn('flex w-full cursor-pointer items-start gap-3 rounded-ui border p-3.5 text-left', authority === v ? 'border-primary bg-primary-subtle/50 ring-1 ring-primary' : 'border-line hover:border-line-strong')}>
                <span className={cn('mt-0.5 grid size-4 place-items-center rounded-full border-2', authority === v ? 'border-primary' : 'border-line-strong')}>{authority === v && <span className="size-1.5 rounded-full bg-primary" />}</span>
                <span><span className="block text-[13px] font-medium">{l}</span><span className="block text-xs text-muted">{d}</span></span>
              </button>
            ))}
          </div>
        )}
        {step === 5 && (
          <div className="py-10">
            <div className="mb-2 flex justify-between text-[13px]"><span className="font-medium">{progress < 40 ? 'Importing products…' : progress < 80 ? 'Importing orders…' : 'Reconciling inventory…'}</span><span className="tabular text-muted">{progress}%</span></div>
            <Progress value={progress} className="h-2" />
          </div>
        )}
        {step === 6 && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-ui bg-success-subtle p-3 text-[13px] text-success"><CircleCheck className="size-5" />Initial synchronization complete</div>
            <div className="grid grid-cols-3 gap-2">{[['Products', '48'], ['Orders', '126'], ['Customers', '210']].map(([l, v]) => <div key={l} className="rounded-ui border border-line p-3"><div className="text-xs text-muted">{l} imported</div><div className="tabular text-lg font-semibold">{v}</div></div>)}</div>
            <div className="flex items-start gap-2 rounded-ui border border-warning/40 bg-warning-subtle/50 p-3 text-[13px]"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />1 product skipped (missing SKU). You can fix it from the sync monitor.</div>
            <p className="text-xs text-muted">Inventory authority: <span className="font-medium text-fg">{authority === 'nexops' ? 'NexOps' : 'WooCommerce'}</span> · All numbers are simulated.</p>
          </div>
        )}
      </div>
    </Modal>
  )
}

function FacebookConnect({ onClose }: { onClose: () => void }) {
  const { setIntegrations, toast } = useStore()
  const [phase, setPhase] = useState<'login' | 'pages' | 'connecting'>('login')
  const [page, setPage] = useState('Dhaka Threads')
  return (
    <Modal open onClose={onClose} size="sm" title="Connect Facebook & Instagram" footer={phase === 'pages' ? <><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={async () => { setPhase('connecting'); await sleep(1300); setIntegrations((is) => is.map((x) => (['messenger', 'instagram'].includes(x.id) ? { ...x, status: 'connected', lastSync: new Date().toISOString() } : x))); toast({ title: `${page} connected (demo)` }); onClose() }}>Connect page</Button></> : undefined}>
      {phase === 'login' && <div className="py-4 text-center"><FacebookMark className="mx-auto size-10" /><p className="mt-3 text-[13px] text-muted">You’ll sign in with Facebook and choose which Page and Instagram account NexOps can access.</p><Button variant="primary" className="mt-4 w-full bg-[#1877F2] hover:bg-[#166fe5]" onClick={() => setPhase('pages')}>Continue with Facebook (demo)</Button></div>}
      {phase !== 'login' && (
        <div className="space-y-2">
          {['Dhaka Threads', 'Dhaka Threads Outlet'].map((p) => (
            <button key={p} onClick={() => setPage(p)} className={cn('flex w-full cursor-pointer items-center gap-3 rounded-ui border p-3 text-left', page === p ? 'border-primary ring-1 ring-primary' : 'border-line')}>
              <FacebookMark className="size-6" /><span className="flex-1 text-[13px] font-medium">{p}</span><InstagramMark className="size-4" />{page === p && <Check className="size-4 text-primary" />}
            </button>
          ))}
          {phase === 'connecting' && <div className="flex items-center gap-2 pt-2 text-xs text-muted"><Loader2 className="size-3.5 animate-spin" />Subscribing to Page webhooks (simulated)…</div>}
          <Badge className="mt-2"><Globe className="size-3" />Permissions: messages, comments, basic insights</Badge>
        </div>
      )}
    </Modal>
  )
}
