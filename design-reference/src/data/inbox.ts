import { daysAgo, minsAgo } from '../lib/utils'

/* ---------- Types ---------- */
export type Platform = 'facebook' | 'instagram'
export type BizCategory = 'kids' | 'women' | 'fashion' | 'gadget' | 'beauty' | 'home' | 'baby' | 'general'
export type Business = { id: string; name: string; category: BizCategory; prefix: string }
export type Account = {
  id: string
  platform: Platform
  name: string
  handle: string
  businessId: string
  hue: number
  status: 'connected' | 'error'
  lastSynced: string
  error?: string
}
export type IVariant = { id: string; size?: string; color?: string; stock: number }
export type IProduct = {
  id: string
  businessId: string
  name: string
  sku: string
  price: number
  discountPrice?: number
  category: string
  tint: string
  kind: 'shirt' | 'bag' | 'shoe' | 'saree' | 'jacket'
  warranty?: string
  variants: IVariant[]
}
export type IMessage = {
  id: string
  from: 'customer' | 'agent' | 'note' | 'system'
  text: string
  at: string
  by?: string
  productId?: string
  attachment?: { name: string; tint?: string }
  read?: boolean
  ai?: boolean
  orderId?: string
}
export type IConversation = {
  id: string
  accountId: string
  customerId: string
  status: 'open' | 'pending' | 'resolved'
  unread: number
  assigneeId?: string
  starred: boolean
  archived: boolean
  messages: IMessage[]
  /** One-time scripted customer reply used to demonstrate the AI journey. */
  followUp?: { text: string; productId?: string }
}
export type ICustomer = {
  id: string
  accountId: string
  name: string
  handle: string
  phone: string
  area: string
  city: string
  tags: string[]
  notes: string[]
  hue: number
  joined: string
}
export type IOrderStatus = 'pending' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled'
export type IOrder = {
  id: string
  customerId: string
  accountId: string
  items: { productId: string; variant: string; qty: number; price: number }[]
  delivery: number
  total: number
  payment: 'COD' | 'Online'
  status: IOrderStatus
  date: string
  courier?: string
  address?: string
}
export type InboxState = {
  businesses: Business[]
  accounts: Account[]
  catalogs: Record<string, IProduct[]>
  customers: ICustomer[]
  conversations: IConversation[]
  orders: IOrder[]
  /** Page-level access, employeeId → accountIds. 'all' = owners/admins/managers. */
  access: Record<string, string[] | 'all'>
  viewAs: string
}

/* ---------- Seeded random ---------- */
let seed = 11
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
const int = (a: number, b: number) => Math.floor(a + rnd() * (b - a + 1))
const pick = <T,>(a: T[]): T => a[Math.floor(rnd() * a.length)]
let idc = 0
const id = (p: string) => `${p}${++idc}`

export const variantLabel = (v: Pick<IVariant, 'color' | 'size'>) => [v.color, v.size].filter(Boolean).join(' / ') || 'Standard'
export const productPriceOf = (p: IProduct) => p.discountPrice ?? p.price
export const totalStock = (p: IProduct) => p.variants.reduce((a, v) => a + v.stock, 0)

/* ---------- Businesses & accounts ---------- */
export const businesses: Business[] = [
  { id: 'auliro-kids', name: 'Auliro Kids', category: 'kids', prefix: 'AK' },
  { id: 'auliro-women', name: 'Auliro Women', category: 'women', prefix: 'AW' },
  { id: 'nex-fashion', name: 'Nex Fashion', category: 'fashion', prefix: 'NF' },
  { id: 'gadget-zone', name: 'Gadget Zone', category: 'gadget', prefix: 'GZ' },
  { id: 'little-bloom', name: 'Little Bloom', category: 'baby', prefix: 'LB' },
  { id: 'urban-style', name: 'Urban Style', category: 'fashion', prefix: 'US' },
  { id: 'beauty-corner', name: 'Beauty Corner', category: 'beauty', prefix: 'BC' },
  { id: 'home-essentials', name: 'Home Essentials', category: 'home', prefix: 'HE' },
  { id: 'baby-boutique', name: 'Baby Boutique', category: 'baby', prefix: 'BB' },
  { id: 'trendy-collection', name: 'Trendy Collection', category: 'general', prefix: 'TC' },
]
const A = (aid: string, platform: Platform, name: string, businessId: string, hue: number, extra: Partial<Account> = {}): Account => ({
  id: aid, platform, name, handle: platform === 'facebook' ? `facebook.com/${name.toLowerCase().replace(/\s/g, '')}` : `@${name.toLowerCase().replace(/ ig$/, '').replace(/\s/g, '.')}`,
  businessId, hue, status: 'connected', lastSynced: minsAgo(int(1, 9)), ...extra,
})
export const accounts: Account[] = [
  A('fb-auliro-kids', 'facebook', 'Auliro Kids', 'auliro-kids', 330),
  A('fb-auliro-women', 'facebook', 'Auliro Women', 'auliro-women', 292),
  A('fb-nex-fashion', 'facebook', 'Nex Fashion', 'nex-fashion', 238),
  A('fb-gadget-zone', 'facebook', 'Gadget Zone', 'gadget-zone', 200),
  A('fb-little-bloom', 'facebook', 'Little Bloom', 'little-bloom', 150),
  A('fb-urban-style', 'facebook', 'Urban Style', 'urban-style', 22, { status: 'error', error: 'Page access token expired. Reconnect to resume receiving and sending messages.', lastSynced: daysAgo(2) }),
  A('fb-beauty-corner', 'facebook', 'Beauty Corner', 'beauty-corner', 345),
  A('fb-home-essentials', 'facebook', 'Home Essentials', 'home-essentials', 38),
  A('fb-baby-boutique', 'facebook', 'Baby Boutique', 'baby-boutique', 180),
  A('fb-trendy-collection', 'facebook', 'Trendy Collection', 'trendy-collection', 268),
  A('ig-auliro-official', 'instagram', 'Auliro Official', 'auliro-kids', 330),
  A('ig-nex-fashion', 'instagram', 'Nex Fashion IG', 'nex-fashion', 238),
  A('ig-gadget-zone', 'instagram', 'Gadget Zone IG', 'gadget-zone', 200),
  A('ig-beauty-corner', 'instagram', 'Beauty Corner IG', 'beauty-corner', 345),
  A('ig-little-bloom', 'instagram', 'Little Bloom IG', 'little-bloom', 150),
]

/* ---------- Catalogs (one per business — never shared) ---------- */
function P(biz: string, key: string, name: string, price: number, kind: IProduct['kind'], tint: string, sizes: string[], colors: string[], o: Partial<IProduct> = {}): IProduct {
  const variants: IVariant[] = colors.flatMap((c) =>
    sizes.map((s) => {
      const r = rnd()
      return { id: `${key}-${c}-${s}`.replace(/[\s/]/g, ''), color: c === '—' ? undefined : c, size: s === '—' ? undefined : s, stock: r < 0.12 ? 0 : r < 0.3 ? int(1, 4) : int(6, 30) }
    }),
  )
  return { id: key, businessId: biz, name, sku: key.toUpperCase(), price, category: '', tint, kind, variants, ...o }
}
const kidsSizes = ['2-3Y', '3-4Y', '4-5Y', '5-6Y']
const babySizes = ['0-3M', '3-6M', '6-12M']
const apparel = ['S', 'M', 'L', 'XL']
export const catalogs: Record<string, IProduct[]> = {
  'auliro-kids': [
    P('auliro-kids', 'ak-frock', 'Floral Cotton Frock', 1150, 'saree', '#E879A6', kidsSizes, ['Pink', 'Yellow'], { discountPrice: 990, category: 'Girls' }),
    P('auliro-kids', 'ak-panjabi', 'Boys Panjabi Set', 1450, 'shirt', '#3B5BA5', kidsSizes, ['Navy', 'White'], { category: 'Boys' }),
    P('auliro-kids', 'ak-dungaree', 'Denim Dungaree', 1350, 'jacket', '#4F86C6', kidsSizes, ['Blue'], { category: 'Unisex' }),
    P('auliro-kids', 'ak-eid', 'Eid Party Frock Set', 2250, 'saree', '#6FCFB4', kidsSizes, ['Mint', 'Peach'], { category: 'Girls' }),
  ],
  'auliro-women': [
    P('auliro-women', 'aw-kurti', 'Cotton Block-Print Kurti', 1650, 'shirt', '#4F55C9', apparel, ['Indigo', 'Black'], { category: 'Kurti' }),
    P('auliro-women', 'aw-3pc', 'Lawn Three-Piece Set', 2950, 'saree', '#D9879A', apparel.slice(0, 3), ['Rose', 'Teal'], { category: 'Three-piece' }),
    P('auliro-women', 'aw-hijab', 'Georgette Hijab', 450, 'bag', '#7C6F9B', ['—'], ['Mauve', 'Black', 'Beige'], { category: 'Hijab' }),
    P('auliro-women', 'aw-saree', 'Dhakai Jamdani Saree', 8900, 'saree', '#B4335A', ['—'], ['Crimson', 'Teal'], { category: 'Saree' }),
  ],
  'nex-fashion': [
    P('nex-fashion', 'nf-tee', 'Oversized Drop-Shoulder Tee', 690, 'shirt', '#1F2937', ['M', 'L', 'XL'], ['Black', 'White', 'Olive'], { category: 'T-shirts' }),
    P('nex-fashion', 'nf-chino', 'Stretch Chino Pant', 1550, 'jacket', '#6B7280', ['30', '32', '34'], ['Khaki', 'Navy'], { category: 'Pants' }),
    P('nex-fashion', 'nf-denim', 'Washed Denim Jacket', 2950, 'jacket', '#3B6EA5', ['M', 'L', 'XL'], ['Blue'], { category: 'Jackets' }),
    P('nex-fashion', 'nf-linen', 'Relaxed Linen Shirt', 1650, 'shirt', '#9DB5A0', ['M', 'L', 'XL'], ['Sage', 'Sand', 'White'], { category: 'Shirts' }),
  ],
  'gadget-zone': [
    P('gadget-zone', 'gz-buds', 'Wireless Earbuds Pro', 2490, 'bag', '#334155', ['—'], ['Black', 'White'], { warranty: '6 months replacement warranty', category: 'Audio' }),
    P('gadget-zone', 'gz-charger', '20W Fast Charger', 890, 'bag', '#64748B', ['—'], ['White'], { warranty: '3 months service warranty', category: 'Accessories' }),
    P('gadget-zone', 'gz-watch', 'Smart Watch S2', 3990, 'bag', '#0EA5E9', ['—'], ['Black', 'Silver'], { warranty: '1 year official warranty', category: 'Wearables' }),
    P('gadget-zone', 'gz-bank', 'Power Bank 10000mAh', 1450, 'bag', '#475569', ['—'], ['Black'], { warranty: '6 months warranty', category: 'Accessories' }),
  ],
  'little-bloom': [
    P('little-bloom', 'lb-romper', 'Organic Baby Romper Set', 950, 'shirt', '#F4B6C2', babySizes, ['Cream', 'Sky'], { category: 'Rompers' }),
    P('little-bloom', 'lb-swaddle', 'Muslin Swaddle Wrap', 750, 'bag', '#BFD8D2', ['—'], ['Mint', 'Grey'], { category: 'Essentials' }),
    P('little-bloom', 'lb-cap', 'Knit Baby Cap & Socks', 480, 'bag', '#F6D6A8', babySizes.slice(0, 2), ['Beige', 'Pink'], { category: 'Accessories' }),
  ],
  'urban-style': [
    P('urban-style', 'us-hoodie', 'Streetwear Hoodie', 2150, 'jacket', '#111827', apparel, ['Black', 'Grey'], { category: 'Hoodies' }),
    P('urban-style', 'us-cargo', 'Utility Cargo Pants', 1850, 'jacket', '#65705A', ['30', '32', '34'], ['Olive', 'Black'], { category: 'Pants' }),
    P('urban-style', 'us-sneaker', 'Canvas Sneakers', 1950, 'shoe', '#E5E7EB', ['40', '41', '42', '43'], ['White', 'Black'], { category: 'Footwear' }),
  ],
  'beauty-corner': [
    P('beauty-corner', 'bc-lip', 'Matte Lipstick', 650, 'bag', '#C2415C', ['—'], ['Rose Nude', 'Cherry Red', 'Mauve'], { category: 'Lips' }),
    P('beauty-corner', 'bc-serum', 'Vitamin C Serum 30ml', 1150, 'bag', '#F59E0B', ['—'], ['—'], { category: 'Skincare' }),
    P('beauty-corner', 'bc-sun', 'Sunscreen SPF 50', 790, 'bag', '#FCD34D', ['—'], ['—'], { category: 'Skincare' }),
    P('beauty-corner', 'bc-kajal', 'Smudge-proof Kajal', 290, 'bag', '#27272A', ['—'], ['Black'], { category: 'Eyes' }),
  ],
  'home-essentials': [
    P('home-essentials', 'he-bed', 'Cotton Bedsheet Set', 2450, 'bag', '#A5B4FC', ['Queen', 'King'], ['Sky', 'Sage', 'Sand'], { category: 'Bedding' }),
    P('home-essentials', 'he-dinner', 'Ceramic Dinner Set (24 pc)', 5200, 'bag', '#E7E5E4', ['—'], ['White'], { category: 'Kitchen' }),
    P('home-essentials', 'he-candle', 'Scented Soy Candle', 590, 'bag', '#FDBA74', ['—'], ['Vanilla', 'Lavender'], { category: 'Decor' }),
  ],
  'baby-boutique': [
    P('baby-boutique', 'bb-box', 'Newborn Gift Box', 3200, 'bag', '#FBCFE8', ['—'], ['Pink', 'Blue'], { category: 'Gifts' }),
    P('baby-boutique', 'bb-frock', 'Party Frock (0-12M)', 1250, 'saree', '#C4B5FD', babySizes, ['Lilac', 'White'], { category: 'Frocks' }),
  ],
  'trendy-collection': [
    P('trendy-collection', 'tc-bag', 'Embroidered Handbag', 1850, 'bag', '#B45309', ['—'], ['Tan', 'Maroon'], { category: 'Bags' }),
    P('trendy-collection', 'tc-set', 'Oxidised Jewellery Set', 980, 'bag', '#92400E', ['—'], ['Silver', 'Gold'], { category: 'Jewellery' }),
    P('trendy-collection', 'tc-scarf', 'Silk Printed Scarf', 720, 'bag', '#7C3AED', ['—'], ['Floral', 'Geometric'], { category: 'Scarves' }),
  ],
}
// Demo anchors: make the stories in the featured conversations hold true.
const setStock = (pid: string, color: string | undefined, size: string | undefined, n: number) =>
  Object.values(catalogs).flat().find((p) => p.id === pid)?.variants.forEach((v) => { if ((!color || v.color === color) && (!size || v.size === size)) v.stock = n })
setStock('nf-tee', 'Black', 'L', 14)
setStock('ak-frock', 'Pink', '3-4Y', 3)
setStock('gz-buds', 'Black', undefined, 22)

/* ---------- Employees & Page-level access ---------- */
export const access: InboxState['access'] = {
  u1: 'all', u2: 'all', u3: 'all',
  u4: ['fb-auliro-kids', 'fb-auliro-women', 'ig-auliro-official'], // Liza
  u5: ['fb-gadget-zone', 'ig-gadget-zone', 'fb-urban-style'], // Nayeem
  u6: [],
}
export const canAccess = (userId: string, accountId: string, a: InboxState['access'] = access) => a[userId] === 'all' || (Array.isArray(a[userId]) && (a[userId] as string[]).includes(accountId))

/* ---------- Customers, conversations, orders ---------- */
const firsts = ['Maliha', 'Zubair', 'Shirin', 'Nafisa', 'Rakib', 'Sumaiya', 'Asif', 'Tahmina', 'Kamrul', 'Ritu', 'Parvez', 'Ariful', 'Farhana', 'Sadia', 'Mehedi', 'Anika', 'Shakil', 'Tasnim', 'Imran', 'Jannatul', 'Arif', 'Rumana', 'Sabbir', 'Lamia', 'Fahim']
const lasts = ['Akter', 'Hossain', 'Islam', 'Rahman', 'Chowdhury', 'Khan', 'Sultana', 'Karim', 'Ahmed', 'Haque', 'Begum', 'Mahmud', 'Barua']
const nameAt = (i: number) => `${firsts[i % firsts.length]} ${lasts[(i * 5 + Math.floor(i / firsts.length)) % lasts.length]}`
const places: [string, string][] = [['Dhanmondi', 'Dhaka'], ['Mirpur 10', 'Dhaka'], ['Uttara', 'Dhaka'], ['GEC Circle', 'Chattogram'], ['Zindabazar', 'Sylhet'], ['Tongi', 'Gazipur'], ['Bashundhara', 'Dhaka'], ['Khulshi', 'Chattogram'], ['Mohammadpur', 'Dhaka'], ['Banani', 'Dhaka'], ['Sonadanga', 'Khulna']]
const tagPool = ['Repeat buyer', 'Prefers bKash', 'Gift orders', 'Price sensitive', 'Eid shopper', 'Bulk buyer']

const openers: Record<string, string[]> = {
  any: ['{p} er price koto?', '{p} ta ki available ache?', 'COD hobe? Chattogram e delivery koto din lagbe?', 'Order korte chai, ki ki lagbe?', 'Hi, is the {p} still in stock?', 'আমি {p} নিতে চাই, দাম কত?', 'Delivery charge koto Dhaka er bhitore?', 'Exchange korte chai, size choto hoise'],
  kids: ['Eid er jonno 5-6 years e ki ki ache?', 'আপু বাচ্চার জন্য 4-5 years সাইজ হবে?'],
  fashion: ['Combo offer ache? 3 ta nile koto porbe?', 'Size guide ta pathan please'],
  women: ['আপু কালারটা কি আসল ছবির মতোই?', 'Kurti er fabric ki cotton?'],
  gadget: ['{p} er warranty koto din?', 'Eta original to? Box pack ache?'],
  beauty: ['Sensitive skin e use kora jabe?', 'Shade ta ki Rose Nude ache?'],
  home: ['King size ache? Colour ki ki?', 'Gift wrap kora jabe?'],
  baby: ['Newborn er jonno safe to?', '3-6 months er size ache?'],
  general: ['Eta ki hand-made?', 'Ekta gift er jonno dorkar, suggestion din'],
}
const agentReplies = ['Ji vai, ekta moment, check kore janacchi.', 'Thanks for messaging us! Our team will confirm shortly.', 'জি আপু, আমরা এখনই জানাচ্ছি।', 'Ji, available ache. Order korte chaile phone number ar address din.']
const catKey = (c: BizCategory) => (c === 'women' ? 'women' : c)

export const customers: ICustomer[] = []
export const conversations: IConversation[] = []
export const orders: IOrder[] = []
let nameIdx = 0
const mkCustomer = (accountId: string, name?: string, extra: Partial<ICustomer> = {}): ICustomer => {
  const [area, city] = pick(places)
  const nm = name ?? nameAt(nameIdx++)
  const acc = accounts.find((a) => a.id === accountId)!
  const c: ICustomer = {
    id: id('ic'), accountId, name: nm,
    handle: acc.platform === 'instagram' ? `@${nm.toLowerCase().replace(/\s/g, '.')}${int(1, 99)}` : `Messenger · PSID ••${int(1000, 9999)}`,
    phone: `01${pick(['7', '8', '9', '5'])}${int(10, 99)}-•••-${int(100, 999)}`, area, city,
    tags: rnd() > 0.55 ? [pick(tagPool)] : [], notes: [], hue: int(0, 360), joined: daysAgo(int(5, 400)), ...extra,
  }
  customers.push(c)
  return c
}
const mkMsg = (from: IMessage['from'], text: string, mins: number, extra: Partial<IMessage> = {}): IMessage => ({ id: id('m'), from, text, at: minsAgo(mins), read: true, ...extra })
const mkOrder = (c: ICustomer, status: IOrderStatus, daysBack: number): IOrder => {
  const acc = accounts.find((a) => a.id === c.accountId)!
  const biz = businesses.find((b) => b.id === acc.businessId)!
  const p = pick(catalogs[biz.id] ?? [])
  const v = pick(p.variants)
  const delivery = c.city === 'Dhaka' ? 70 : 130
  const o: IOrder = {
    id: `${biz.prefix}-${int(20100, 29999)}`, customerId: c.id, accountId: c.accountId,
    items: [{ productId: p.id, variant: variantLabel(v), qty: 1, price: productPriceOf(p) }],
    delivery, total: productPriceOf(p) + delivery, payment: rnd() > 0.4 ? 'COD' : 'Online', status, date: daysAgo(daysBack, int(10, 20)),
    courier: ['shipped', 'delivered'].includes(status) ? pick(['Steadfast', 'Pathao', 'REDX']) : undefined,
  }
  orders.push(o)
  return o
}
const mkConv = (c: ICustomer, msgs: IMessage[], extra: Partial<IConversation> = {}): IConversation => {
  const unread = msgs.filter((m) => m.read === false && m.from === 'customer').length
  const accId = c.accountId
  const assignees: string[] = ['u3', 'u4', 'u5'].filter((u) => canAccess(u, accId))
  const conv: IConversation = {
    id: id('cv'), accountId: accId, customerId: c.id, status: unread || msgs.at(-1)!.from === 'customer' ? 'open' : 'pending', unread,
    assigneeId: rnd() > 0.35 ? pick(assignees) : undefined, starred: rnd() > 0.9, archived: false, messages: msgs, ...extra,
  }
  conversations.push(conv)
  return conv
}

// Featured conversations (the demo storylines)
{
  const c = mkCustomer('fb-auliro-kids', 'Rahim Ahmed', { area: 'Mirpur 10', city: 'Dhaka', tags: ['Repeat buyer'], phone: '01712-•••-482', notes: ['Prefers delivery after 6 PM.'] })
  mkOrder(c, 'delivered', 24); mkOrder(c, 'pending', 2)
  mkConv(c, [
    mkMsg('customer', 'Assalamu alaikum', 1500),
    mkMsg('agent', 'Walaikum assalam vai! How can we help?', 1490, { by: 'Liza Khatun', read: true }),
    mkMsg('customer', '', 16, { attachment: { name: 'dress_photo.jpg', tint: '#E879A6' }, read: false }),
    mkMsg('customer', 'Vai ei dress er 3-4 years size available?', 14, { read: false }),
  ], { assigneeId: 'u4', followUp: { text: 'Eita ei Floral Frock ta vai, Pink color', productId: 'ak-frock' } })
}
{
  const c = mkCustomer('fb-nex-fashion', 'Tanvir Ahmed', { area: 'Uttara', city: 'Dhaka', tags: ['Size L', 'Prefers bKash'] })
  mkOrder(c, 'delivered', 40)
  mkConv(c, [mkMsg('customer', 'Vai black color L size available? Price koto?', 3, { read: false })], { assigneeId: undefined, followUp: { text: 'Ei tee ta vai, Oversized Drop-Shoulder', productId: 'nf-tee' } })
}
{
  const c = mkCustomer('fb-gadget-zone', 'Mahfuz Rahman', { area: 'Banani', city: 'Dhaka' })
  mkConv(c, [mkMsg('customer', 'ভাই Wireless Earbuds Pro এর warranty কত দিনের? দাম কত?', 9, { read: false })], { assigneeId: 'u5' })
}
{
  const c = mkCustomer('ig-beauty-corner', 'Nadia Chowdhury', { area: 'GEC Circle', city: 'Chattogram', tags: ['Eid shopper'] })
  mkConv(c, [mkMsg('customer', 'Hi! Is the Matte Lipstick available in Rose Nude? How much is delivery to Chattogram?', 22, { read: false })], { assigneeId: undefined })
}
{
  const c = mkCustomer('fb-auliro-women', 'Nusrat Jahan', { area: 'Dhanmondi', city: 'Dhaka', tags: ['VIP', 'Gift orders'] })
  const o = mkOrder(c, 'shipped', 1)
  mkOrder(c, 'delivered', 33); mkOrder(c, 'delivered', 70)
  mkConv(c, [
    mkMsg('customer', 'আপু আমার অর্ডারটা কবে পাব?', 300),
    mkMsg('agent', 'জি আপু, আজ কুরিয়ারে হ্যান্ডওভার করা হয়েছে। ট্র্যাকিং নম্বর SMS এ যাবে।', 280, { by: 'Liza Khatun' }),
    mkMsg('system', `Order ${o.id} shipped via ${o.courier}`, 270, { orderId: o.id }),
    mkMsg('note', 'VIP customer — offer free delivery on next order.', 260, { by: 'Mitu Akter' }),
    mkMsg('customer', 'Thank you apu!', 240),
  ], { status: 'pending', assigneeId: 'u4', starred: true })
}

// Generated conversations for every connected account
accounts.forEach((acc) => {
  const biz = businesses.find((b) => b.id === acc.businessId)!
  const catalog = catalogs[biz.id]
  const n = int(4, 6)
  for (let i = 0; i < n; i++) {
    const c = mkCustomer(acc.id)
    if (rnd() > 0.5) mkOrder(c, pick(['delivered', 'delivered', 'shipped', 'pending', 'cancelled'] as IOrderStatus[]), int(1, 60))
    const p = pick(catalog)
    const pool = [...openers.any, ...(openers[catKey(biz.category)] ?? [])]
    const first = pick(pool).replace('{p}', p.name)
    const mins = int(8, 5000)
    const msgs: IMessage[] = []
    const answered = rnd() > 0.55
    if (answered) {
      msgs.push(mkMsg('customer', first, mins + 40))
      msgs.push(mkMsg('agent', pick(agentReplies), mins + 30, { by: pick(['Liza Khatun', 'Nayeem Hasan', 'Sohel Rana']) }))
      if (rnd() > 0.5) msgs.push(mkMsg('customer', pick(['Okay thanks vai', 'ঠিক আছে, ধন্যবাদ', 'Alright, will confirm tonight', 'Bkash e payment dibo']), mins))
    } else {
      msgs.push(mkMsg('customer', first, mins, { read: rnd() > 0.45 ? false : true }))
      if (msgs[0].read === false && rnd() > 0.6) msgs.push(mkMsg('customer', pick(['Reply den please', 'Vai active achen?', '?']), Math.max(2, mins - 3), { read: false }))
    }
    const resolved = answered && rnd() > 0.7
    const conv = mkConv(c, msgs, resolved ? { status: 'resolved' } : {})
    if (rnd() > 0.93) conv.archived = true
  }
})
conversations.sort((a, b) => b.messages.at(-1)!.at.localeCompare(a.messages.at(-1)!.at))

export function initialInbox(): InboxState {
  return { businesses, accounts, catalogs, customers, conversations, orders, access, viewAs: 'u1' }
}
