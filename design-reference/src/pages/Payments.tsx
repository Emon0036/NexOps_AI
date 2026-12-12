import { useState } from 'react'
import { Banknote, CircleCheck, Clock, HandCoins, XCircle, ShieldCheck, Loader2, KeyRound, ExternalLink, Download, CreditCard, AlertTriangle } from 'lucide-react'
import { useStore, useLookup } from '../store'
import { Badge, Button, Card, CardHeader, Field, Input, Modal, PageHeader, PayBadge, Segmented, Stat, Stepper, td, th, tr, DemoNote, SearchInput, Toggle } from '../components/ui'
import { ProviderTile } from '../components/brand'
import { orderTotal, type PaymentStatus } from '../data/mock'
import { cn, fmtBDT, fmtBDTCompact, fmtDate, sleep } from '../lib/utils'

export default function PaymentsPage() {
  const { orders, integrations, setIntegrations, navigate, toast } = useStore()
  const L = useLookup()
  const [filter, setFilter] = useState<'all' | PaymentStatus>('all')
  const [q, setQ] = useState('')
  const [setup, setSetup] = useState(false)
  const txns = orders.map((o, i) => ({ id: `TXN${(884120 - i * 37).toString()}`, o, amount: orderTotal(o) }))
  const sum = (s: PaymentStatus) => txns.filter((t) => t.o.payment === s).reduce((a, t) => a + t.amount, 0)
  const list = txns.filter((t) => (filter === 'all' || t.o.payment === filter) && `${t.id} ${t.o.id} ${L.customer(t.o.customerId).name}`.toLowerCase().includes(q.toLowerCase()))
  const gateways = integrations.filter((i) => i.category === 'Payments')

  return (
    <div>
      <PageHeader title="Payments" desc="Track online payments and Cash-on-Delivery receivables." actions={<><Button size="sm" icon={<Download />} onClick={() => toast({ title: 'Payment report exported (demo)' })}>Export</Button><Button size="sm" variant="primary" icon={<CreditCard />} onClick={() => setSetup(true)}>Set up gateway</Button></>} />
      <DemoNote className="mb-4">All transactions shown are demonstration records. No real payments are processed in this prototype.</DemoNote>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Stat label="Total payments" value={fmtBDTCompact(sum('paid') + sum('cod') + sum('pending'))} icon={<Banknote />} trend={11.2} foot="vs prev." />
        <Stat label="Paid orders" value={txns.filter((t) => t.o.payment === 'paid').length} icon={<CircleCheck />} foot={fmtBDTCompact(sum('paid'))} />
        <Stat label="Pending payments" value={txns.filter((t) => t.o.payment === 'pending').length} icon={<Clock />} foot={fmtBDTCompact(sum('pending'))} />
        <Stat label="COD receivables" value={fmtBDTCompact(sum('cod'))} icon={<HandCoins />} foot="held by couriers" />
        <Stat label="Failed transactions" value={txns.filter((t) => t.o.payment === 'failed').length} icon={<XCircle />} foot="need follow-up" />
      </div>
      <div className="mt-4 grid gap-4 xl:grid-cols-[1fr_320px]">
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 px-5 pt-4 pb-3">
            <Segmented value={filter} onChange={setFilter} size="sm" options={[{ value: 'all', label: 'All' }, { value: 'paid', label: 'Paid' }, { value: 'pending', label: 'Pending' }, { value: 'cod', label: 'COD' }, { value: 'failed', label: 'Failed' }, { value: 'refunded', label: 'Refunded' }]} />
            <span className="flex-1" />
            <SearchInput value={q} onChange={setQ} placeholder="Search transaction or order" className="w-full sm:w-60" />
          </div>
          <div className="max-h-[560px] overflow-auto">
            <table className="w-full">
              <thead><tr><th className={th}>Transaction</th><th className={th}>Order</th><th className={th}>Customer</th><th className={cn(th, 'text-right')}>Amount</th><th className={th}>Method</th><th className={th}>Status</th><th className={th}>Date</th></tr></thead>
              <tbody>
                {list.map((t) => (
                  <tr key={t.id} className={cn(tr, 'cursor-pointer')} onClick={() => navigate('orders', t.o.id)}>
                    <td className={cn(td, 'font-mono text-xs')}>{t.o.method === 'COD' ? '—' : t.id}</td>
                    <td className={cn(td, 'font-medium')}>{t.o.id}</td>
                    <td className={td}>{L.customer(t.o.customerId).name}</td>
                    <td className={cn(td, 'tabular text-right font-medium')}>{fmtBDT(t.amount)}</td>
                    <td className={td}><MethodChip m={t.o.method} /></td>
                    <td className={td}><PayBadge s={t.o.payment} /></td>
                    <td className={cn(td, 'text-muted')}>{fmtDate(t.o.date, true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card>
          <CardHeader title="Payment gateways" desc="Configure how customers pay online" />
          <div className="space-y-2 px-3 pb-3">
            {gateways.map((g) => (
              <div key={g.id} className="flex items-center gap-3 rounded-ui border border-line p-3">
                <ProviderTile label={g.label} color={g.color} className="size-9 text-[11px]" />
                <div className="min-w-0 flex-1"><div className="text-[13px] font-medium">{g.name}</div><div className="mt-0.5"><GatewayStatus s={g.status} /></div></div>
                {g.id === 'sslcommerz' ? <Button size="xs" onClick={() => setSetup(true)}>{g.status === 'connected' ? 'Configure' : 'Connect'}</Button> : <Button size="xs" onClick={async () => { setIntegrations((is) => is.map((x) => (x.id === g.id ? { ...x, status: 'connecting' } : x))); await sleep(1400); setIntegrations((is) => is.map((x) => (x.id === g.id ? { ...x, status: 'connected', lastSync: new Date().toISOString() } : x))); toast({ title: `${g.name} reconnected (sandbox)` }) }}>{g.status === 'failed' ? 'Reconnect' : 'Configure'}</Button>}
              </div>
            ))}
            <div className="rounded-ui border border-line p-3">
              <div className="flex items-center justify-between text-[13px]"><span>Cash on Delivery</span><Toggle checked onChange={() => toast({ title: 'COD is managed in Delivery settings', tone: 'info' })} label="Cash on delivery" /></div>
              <p className="mt-1 text-xs text-muted">Collected by Steadfast and Pathao; reconciled weekly.</p>
            </div>
          </div>
        </Card>
      </div>
      {setup && <SSLWizard onClose={() => setSetup(false)} />}
    </div>
  )
}
const MethodChip = ({ m }: { m: string }) => (
  <span className="inline-flex items-center gap-1.5 text-[13px]"><span className={cn('size-2 rounded-full', { COD: 'bg-subtle', bKash: 'bg-[#E2136E]', Nagad: 'bg-[#F6921E]', SSLCOMMERZ: 'bg-[#1E4E9A]', Card: 'bg-info' }[m])} />{m}</span>
)
export const GatewayStatus = ({ s }: { s: string }) =>
  s === 'connected' ? <Badge tone="success" dot>Connected</Badge> : s === 'connecting' ? <Badge tone="info"><Loader2 className="size-3 animate-spin" />Connecting</Badge> : s === 'failed' ? <Badge tone="danger" dot>Connection failed</Badge> : <Badge>Not connected</Badge>

function SSLWizard({ onClose }: { onClose: () => void }) {
  const { setIntegrations, toast } = useStore()
  const [step, setStep] = useState(0)
  const [cred, setCred] = useState({ id: '', pass: '' })
  const [sandbox, setSandbox] = useState(true)
  const [state, setState] = useState<'idle' | 'testing' | 'ok' | 'fail'>('idle')
  const test = async () => {
    setState('testing')
    await sleep(1500)
    // placeholder rule so both success and failure states can be demonstrated
    setState(cred.id.length >= 4 && cred.pass.length >= 4 ? 'ok' : 'fail')
  }
  return (
    <Modal open onClose={onClose} title="Connect SSLCOMMERZ" desc={<Stepper steps={['Credentials', 'Verify', 'Done']} current={step} className="mt-3" />}
      footer={step === 0 ? <><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!cred.id || !cred.pass} onClick={() => { setStep(1); test() }}>Verify connection</Button></> : step === 1 ? <><Button onClick={() => { setStep(0); setState('idle') }}>Back</Button>{state === 'fail' && <Button onClick={test}>Retry</Button>}<Button variant="primary" disabled={state !== 'ok'} onClick={() => { setIntegrations((is) => is.map((x) => (x.id === 'sslcommerz' ? { ...x, status: 'connected', lastSync: new Date().toISOString() } : x))); setStep(2) }}>Activate</Button></> : <Button variant="primary" onClick={() => { onClose(); toast({ title: 'SSLCOMMERZ connected in sandbox mode' }) }}>Done</Button>}>
      {step === 0 && (
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-ui bg-surface-2/60 p-3"><ProviderTile label="SSL" color="#1E4E9A" /><div className="text-[13px]"><div className="font-medium">SSLCOMMERZ Payment Gateway</div><div className="text-xs text-muted">Cards, bKash, Nagad, Rocket and internet banking.</div></div></div>
          <Field label="Store ID" hint="Find it in your SSLCOMMERZ merchant panel"><Input value={cred.id} onChange={(e) => setCred({ ...cred, id: e.target.value })} placeholder="yourstore_test_00000" className="font-mono" /></Field>
          <Field label="Store password"><Input type="password" value={cred.pass} onChange={(e) => setCred({ ...cred, pass: e.target.value })} placeholder="••••••••••" /></Field>
          <div className="flex items-center justify-between rounded-ui border border-line p-3 text-[13px]"><div><div className="font-medium">Sandbox mode</div><div className="text-xs text-muted">Test with no real money movement</div></div><Toggle checked={sandbox} onChange={setSandbox} label="Sandbox mode" /></div>
          <DemoNote><KeyRound className="mr-1 inline size-3" />Use placeholder values only. Credentials are not stored or transmitted by this prototype. Fewer than 4 characters will simulate a failure.</DemoNote>
        </div>
      )}
      {step === 1 && (
        <div className="py-8 text-center">
          {state === 'testing' && <><Loader2 className="mx-auto size-8 animate-spin text-primary" /><div className="mt-3 font-medium">Verifying credentials…</div><p className="text-[13px] text-muted">Contacting sandbox endpoint (simulated)</p></>}
          {state === 'ok' && <><div className="mx-auto grid size-12 place-items-center rounded-full bg-success-subtle text-success"><ShieldCheck className="size-6" /></div><div className="mt-3 font-medium">Credentials verified</div><p className="text-[13px] text-muted">Sandbox store responded successfully. IPN URL will be configured automatically.</p></>}
          {state === 'fail' && <><div className="mx-auto grid size-12 place-items-center rounded-full bg-danger-subtle text-danger"><AlertTriangle className="size-6" /></div><div className="mt-3 font-medium">Verification failed</div><p className="text-[13px] text-muted">Store ID or password was rejected. Check your merchant panel and try again.</p></>}
        </div>
      )}
      {step === 2 && (
        <div className="py-8 text-center"><div className="mx-auto grid size-12 place-items-center rounded-full bg-success-subtle text-success"><CircleCheck className="size-6" /></div><div className="mt-3 font-medium">SSLCOMMERZ is active {sandbox && '(sandbox)'}</div><p className="mx-auto max-w-sm text-[13px] text-muted">Online payments will show as “Pending” until the gateway confirms them via IPN.</p><Button variant="ghost" size="sm" className="mt-2" icon={<ExternalLink />}>Payment flow docs</Button></div>
      )}
    </Modal>
  )
}
