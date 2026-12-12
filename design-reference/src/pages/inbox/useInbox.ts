import { useCallback } from 'react'
import { useStore } from '../../store'
import type { Account, IConversation, IMessage, IOrder, ICustomer } from '../../data/inbox'
import { uid } from '../../lib/utils'
import { team } from '../../data/mock'

export const empName = (id?: string) => team.find((m) => m.id === id)?.name ?? 'Unassigned'

/** All inbox mutations live here so components stay presentational (and a Socket.IO layer could replace them later). */
export function useInboxActions() {
  const { inbox, setInbox, toast } = useStore()
  const patchConv = useCallback((id: string, patch: Partial<IConversation>) => setInbox((s) => ({ ...s, conversations: s.conversations.map((c) => (c.id === id ? { ...c, ...patch } : c)) })), [setInbox])
  const pushMsg = useCallback((id: string, msg: Omit<IMessage, 'id'> & { id?: string }, patch: Partial<IConversation> = {}) => setInbox((s) => ({ ...s, conversations: s.conversations.map((c) => (c.id === id ? { ...c, ...patch, messages: [...c.messages, { ...msg, id: msg.id ?? uid('m') }] } : c)) })), [setInbox])
  const markMsgRead = useCallback((convId: string, msgId: string) => setInbox((s) => ({ ...s, conversations: s.conversations.map((c) => (c.id === convId ? { ...c, messages: c.messages.map((m) => (m.id === msgId ? { ...m, read: true } : m)) } : c)) })), [setInbox])
  const markRead = useCallback((id: string) => setInbox((s) => ({ ...s, conversations: s.conversations.map((c) => (c.id === id && c.unread ? { ...c, unread: 0, messages: c.messages.map((m) => (m.from === 'customer' ? { ...m, read: true } : m)) } : c)) })), [setInbox])
  const markUnread = useCallback((id: string) => setInbox((s) => ({ ...s, conversations: s.conversations.map((c) => (c.id === id ? { ...c, unread: Math.max(1, c.unread) } : c)) })), [setInbox])
  const patchCustomer = useCallback((id: string, patch: Partial<ICustomer>) => setInbox((s) => ({ ...s, customers: s.customers.map((c) => (c.id === id ? { ...c, ...patch } : c)) })), [setInbox])
  const setViewAs = useCallback((viewAs: string) => setInbox((s) => ({ ...s, viewAs })), [setInbox])
  const reconnect = useCallback((accId: string) => setInbox((s) => ({ ...s, accounts: s.accounts.map((a) => (a.id === accId ? { ...a, status: 'connected', error: undefined, lastSynced: new Date().toISOString() } : a)) })), [setInbox])
  const addAccount = useCallback((a: Account) => setInbox((s) => ({ ...s, accounts: [...s.accounts, a], businesses: s.businesses.some((b) => b.id === a.businessId) ? s.businesses : [...s.businesses, { id: a.businessId, name: a.name, category: 'general', prefix: a.name.slice(0, 2).toUpperCase() }], catalogs: { ...s.catalogs, [a.businessId]: s.catalogs[a.businessId] ?? [] } })), [setInbox])
  const createOrder = useCallback((o: IOrder, convId: string) => {
    setInbox((s) => ({
      ...s,
      orders: [o, ...s.orders],
      // Stock is deducted only from the catalog of the business that owns this account.
      catalogs: Object.fromEntries(Object.entries(s.catalogs).map(([bid, ps]) => [bid, bid !== s.accounts.find((a) => a.id === o.accountId)?.businessId ? ps : ps.map((p) => { const it = o.items.find((i) => i.productId === p.id); return it ? { ...p, variants: p.variants.map((v) => ([v.color, v.size].filter(Boolean).join(' / ') || 'Standard') === it.variant ? { ...v, stock: Math.max(0, v.stock - it.qty) } : v) } : p })])),
      conversations: s.conversations.map((c) => (c.id === convId ? { ...c, status: 'pending', messages: [...c.messages, { id: uid('m'), from: 'system', text: `Order ${o.id} created · ${o.payment} · ৳${o.total.toLocaleString('en-IN')}`, at: new Date().toISOString(), orderId: o.id }] } : c)),
    }))
  }, [setInbox])
  return { inbox, patchConv, pushMsg, markMsgRead, markRead, markUnread, patchCustomer, setViewAs, reconnect, addAccount, createOrder, toast }
}
