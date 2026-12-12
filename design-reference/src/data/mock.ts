import { daysAgo, minsAgo, NOW } from '../lib/utils'
import type { Channel } from '../components/brand'

// Deterministic PRNG so demo data is stable across reloads.
let seed = 42
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]
const int = (a: number, b: number) => Math.floor(a + rnd() * (b - a + 1))

/* ---------- Types ---------- */
export type Variant = { id: string; size?: string; color?: string; stock: number; sku: string }
export type ProductStatus = 'active' | 'draft' | 'archived'
export type Product = {
  id: string
  name: string
  sku: string
  category: string
  price: number
  discountPrice?: number
  cost: number
  status: ProductStatus
  channels: ('messenger' | 'website' | 'instagram' | 'woocommerce')[]
  tint: string
  kind: 'shirt' | 'bag' | 'shoe' | 'saree' | 'jacket'
  variants: Variant[]
  sold: number
  inquiries: number
  description: string
  lowStockAt: number
}
export type OrderStatus = 'pending' | 'confirmed' | 'processing' | 'shipped' | 'delivered' | 'cancelled' | 'returned'
export type PaymentStatus = 'paid' | 'pending' | 'cod' | 'failed' | 'refunded'
export type PaymentMethod = 'COD' | 'bKash' | 'Nagad' | 'SSLCOMMERZ' | 'Card'
export type Courier = 'Steadfast' | 'Pathao' | 'REDX'
export type OrderItem = { productId: string; variant: string; qty: number; price: number }
export type Order = {
  id: string
  customerId: string
  source: Channel
  items: OrderItem[]
  discount: number
  delivery: number
  payment: PaymentStatus
  method: PaymentMethod
  status: OrderStatus
  date: string
  assignee: string
  address: string
  courier?: Courier
  tracking?: string
  notes: { by: string; text: string; at: string }[]
  timeline: { status: string; at: string; by?: string }[]
}
export type Customer = {
  id: string
  name: string
  phone: string
  email: string
  city: string
  area: string
  tags: string[]
  status: 'new' | 'returning' | 'vip' | 'at-risk'
  assignee: string
  joined: string
  notes: string[]
  hue: number
}
export type Message = {
  id: string
  from: 'customer' | 'agent' | 'note' | 'system'
  text: string
  at: string
  by?: string
  productId?: string
  attachment?: string
  read?: boolean
  ai?: boolean
}
export type Conversation = {
  id: string
  customerId: string
  channel: 'messenger' | 'instagram' | 'website'
  status: 'open' | 'resolved'
  unread: number
  assignee?: string
  messages: Message[]
  ai?: AIAnalysis
}
export type AIAnalysis = {
  language: string
  intent: string
  entities: { label: string; value: string; known: boolean }[]
  action: string
  draft: string
  alternatives: string[]
}

/* ---------- Team ---------- */
export type Role = 'Business Owner' | 'Admin' | 'Manager' | 'Moderator' | 'Viewer'
export type Member = {
  id: string
  name: string
  email: string
  role: Role
  status: 'active' | 'invited'
  lastActive: string
  hue: number
}
export const team: Member[] = [
  { id: 'u1', name: 'Rafiq Islam', email: 'rafiq@dhakathreads.com', role: 'Business Owner', status: 'active', lastActive: minsAgo(1), hue: 238 },
  { id: 'u2', name: 'Mitu Akter', email: 'mitu@dhakathreads.com', role: 'Admin', status: 'active', lastActive: minsAgo(14), hue: 330 },
  { id: 'u3', name: 'Sohel Rana', email: 'sohel@dhakathreads.com', role: 'Manager', status: 'active', lastActive: minsAgo(55), hue: 160 },
  { id: 'u4', name: 'Liza Khatun', email: 'liza@dhakathreads.com', role: 'Moderator', status: 'active', lastActive: minsAgo(3), hue: 20 },
  { id: 'u5', name: 'Nayeem Hasan', email: 'nayeem@dhakathreads.com', role: 'Moderator', status: 'active', lastActive: minsAgo(180), hue: 200 },
  { id: 'u6', name: 'Priya Das', email: 'priya@dhakathreads.com', role: 'Viewer', status: 'invited', lastActive: daysAgo(2), hue: 280 },
]
export const memberName = (id?: string) => team.find((m) => m.id === id)?.name ?? 'Unassigned'

/* ---------- Products ---------- */
const mkVariants = (sku: string, sizes: string[], colors: string[], lowBias = 0): Variant[] =>
  colors.flatMap((c) =>
    sizes.map((s) => {
      const r = rnd()
      const stock = r < 0.08 + lowBias ? 0 : r < 0.2 + lowBias ? int(1, 4) : int(6, 38)
      return { id: `${sku}-${c.slice(0, 3).toUpperCase()}-${s}`, size: s, color: c, stock, sku: `${sku}-${c.slice(0, 2).toUpperCase()}${s}` }
    }),
  )

const P = (
  id: string,
  name: string,
  sku: string,
  category: string,
  price: number,
  kind: Product['kind'],
  tint: string,
  sizes: string[],
  colors: string[],
  extra: Partial<Product> = {},
  lowBias = 0,
): Product => ({
  id,
  name,
  sku,
  category,
  price,
  cost: Math.round(price * 0.52),
  status: 'active',
  channels: ['messenger', 'website', 'instagram'],
  tint,
  kind,
  variants: mkVariants(sku, sizes, colors, lowBias),
  sold: int(40, 420),
  inquiries: int(30, 260),
  description: '',
  lowStockAt: 5,
  ...extra,
})

export const initialProducts: Product[] = [
  P('p1', 'Indigo Block-Print Kurti', 'DT-KUR-01', "Women's Wear", 1850, 'shirt', '#4F55C9', ['S', 'M', 'L', 'XL'], ['Indigo', 'Black'], { sold: 486, inquiries: 312, discountPrice: 1650, description: 'Hand block-printed cotton kurti with mirror-work neckline. Breathable, everyday wear.' }, 0.15),
  P('p2', 'Premium Cotton Panjabi', 'DT-PNJ-02', "Men's Wear", 2450, 'shirt', '#C7A16B', ['M', 'L', 'XL', 'XXL'], ['Off-white', 'Maroon'], { sold: 392, inquiries: 188, description: 'Fine-count cotton panjabi with tonal embroidery on the placket.' }),
  P('p3', 'Oversized Drop-Shoulder Tee', 'DT-TEE-03', "Men's Wear", 690, 'shirt', '#1F2937', ['M', 'L', 'XL'], ['Black', 'White', 'Olive'], { sold: 618, inquiries: 241, description: '220 GSM combed cotton, relaxed fit.' }, 0.12),
  P('p4', 'Dhakai Jamdani Saree', 'DT-SAR-04', 'Sarees', 8900, 'saree', '#B4335A', ['Free'], ['Crimson', 'Teal', 'Ivory'], { sold: 74, inquiries: 205, description: 'Handwoven Dhakai Jamdani with traditional motifs.', channels: ['messenger', 'website'] }),
  P('p5', 'Washed Denim Jacket', 'DT-JKT-05', "Men's Wear", 2950, 'jacket', '#3B6EA5', ['M', 'L', 'XL'], ['Light Blue', 'Dark Blue'], { sold: 128, inquiries: 96 }),
  P('p6', 'Relaxed Linen Shirt', 'DT-SHT-06', "Men's Wear", 1650, 'shirt', '#9DB5A0', ['M', 'L', 'XL'], ['Sage', 'Sand', 'White'], { sold: 211, inquiries: 102 }),
  P('p7', 'Lawn Three-Piece Set', 'DT-3PC-07', "Women's Wear", 3200, 'saree', '#D9879A', ['S', 'M', 'L'], ['Rose', 'Mint'], { sold: 266, inquiries: 174, discountPrice: 2850 }, 0.1),
  P('p8', 'Handstitched Leather Sandal', 'DT-SND-08', 'Footwear', 1450, 'shoe', '#8B5A3C', ['40', '41', '42', '43'], ['Tan', 'Brown'], { sold: 154, inquiries: 88, channels: ['messenger', 'website', 'woocommerce'] }),
  P('p9', 'Georgette Hijab', 'DT-HJB-09', 'Accessories', 450, 'bag', '#7C6F9B', ['Free'], ['Mauve', 'Black', 'Beige', 'Navy'], { sold: 702, inquiries: 66 }),
  P('p10', 'Kids Festive Panjabi', 'DT-KPN-10', 'Kids', 1250, 'shirt', '#E0A93B', ['4Y', '6Y', '8Y', '10Y'], ['Mustard', 'Sky'], { sold: 98, inquiries: 54, status: 'draft' }),
  P('p11', 'Stretch Chino Pant', 'DT-CHN-11', "Men's Wear", 1550, 'jacket', '#6B7280', ['30', '32', '34', '36'], ['Khaki', 'Navy'], { sold: 176, inquiries: 47 }),
  P('p12', 'Canvas Market Tote', 'DT-TOT-12', 'Accessories', 850, 'bag', '#A3A07A', ['Free'], ['Natural', 'Black'], { sold: 133, inquiries: 39, channels: ['website', 'woocommerce'] }),
]
// Make the demo story consistent: Kurti Black L is running low; tee black L available.
initialProducts[0].variants.forEach((v) => {
  if (v.color === 'Black' && v.size === 'L') v.stock = 2
  if (v.color === 'Indigo' && v.size === 'M') v.stock = 0
})
initialProducts[2].variants.forEach((v) => {
  if (v.color === 'Black' && v.size === 'L') v.stock = 14
})

export const productStock = (p: Product) => p.variants.reduce((a, v) => a + v.stock, 0)
export const productPrice = (p: Product) => p.discountPrice ?? p.price

/* ---------- Customers ---------- */
const names = [
  ['Nusrat Jahan', 'Dhaka', 'Dhanmondi'],
  ['Tanvir Ahmed', 'Dhaka', 'Mirpur 10'],
  ['Farhana Akter', 'Chattogram', 'GEC Circle'],
  ['Rakibul Hasan', 'Dhaka', 'Uttara Sector 7'],
  ['Sadia Islam', 'Sylhet', 'Zindabazar'],
  ['Mehedi Hasan', 'Gazipur', 'Tongi'],
  ['Anika Rahman', 'Dhaka', 'Bashundhara R/A'],
  ['Shakil Khan', 'Rajshahi', 'Shaheb Bazar'],
  ['Tasnim Chowdhury', 'Chattogram', 'Khulshi'],
  ['Imran Hossain', 'Khulna', 'Sonadanga'],
  ['Jannatul Ferdous', 'Narayanganj', 'Chashara'],
  ['Arif Mahmud', 'Cumilla', 'Kandirpar'],
  ['Rumana Begum', 'Dhaka', 'Mohammadpur'],
  ['Sabbir Rahman', 'Dhaka', 'Banani'],
  ['Lamia Haque', 'Barishal', 'Sadar Road'],
  ['Fahim Morshed', 'Dhaka', 'Badda'],
]
const tagPool = ['Kurti lover', 'Bulk buyer', 'Eid shopper', 'Prefers bKash', 'Size L', 'Gift orders', 'Price sensitive']
export const initialCustomers: Customer[] = names.map(([name, city, area], i) => ({
  id: `c${i + 1}`,
  name,
  phone: `01${pick(['7', '8', '9', '5', '3'])}${int(10, 99)}-•••-${int(100, 999)}`,
  email: `${name.split(' ')[0].toLowerCase()}.${int(10, 99)}@gmail.com`,
  city,
  area,
  tags: i % 3 === 0 ? [pick(tagPool), pick(tagPool)].filter((v, j, a) => a.indexOf(v) === j) : [pick(tagPool)],
  status: i < 3 ? 'vip' : i % 5 === 4 ? 'at-risk' : i > 12 ? 'new' : 'returning',
  assignee: pick(['u4', 'u5', 'u3']),
  joined: daysAgo(int(20, 400)),
  notes: i === 0 ? ['Prefers evening delivery after 6 PM.'] : [],
  hue: int(0, 360),
}))
initialCustomers[3].status = 'returning'
initialCustomers[3].tags = ['Size L', 'Prefers bKash']

/* ---------- Orders ---------- */
const statuses: OrderStatus[] = ['pending', 'pending', 'confirmed', 'processing', 'shipped', 'shipped', 'delivered', 'delivered', 'delivered', 'delivered', 'cancelled', 'returned']
const sources: Channel[] = ['messenger', 'messenger', 'messenger', 'instagram', 'website', 'woocommerce', 'manual']
const couriers: Courier[] = ['Steadfast', 'Pathao', 'REDX']
const tl = (status: OrderStatus, start: string) => {
  const seq = ['Order placed', 'Confirmed', 'Processing', 'Courier booked', 'Picked up', 'In transit', 'Delivered']
  const upto = { pending: 1, confirmed: 2, processing: 3, shipped: 6, delivered: 7, cancelled: 1, returned: 7 }[status]
  const t0 = new Date(start).getTime()
  const out = seq.slice(0, upto).map((s, i) => ({ status: s, at: new Date(t0 + i * 3.6e6 * 7).toISOString() }))
  if (status === 'cancelled') out.push({ status: 'Cancelled', at: new Date(t0 + 3.6e6 * 2).toISOString() })
  if (status === 'returned') out.push({ status: 'Returned to merchant', at: new Date(t0 + 3.6e6 * 60).toISOString() })
  return out
}
export const initialOrders: Order[] = Array.from({ length: 38 }, (_, i) => {
  const status = i < 4 ? 'pending' : pick(statuses)
  const source = pick(sources)
  const items: OrderItem[] = Array.from({ length: rnd() > 0.7 ? 2 : 1 }, () => {
    const p = pick(initialProducts.slice(0, 9))
    const v = pick(p.variants)
    return { productId: p.id, variant: [v.color, v.size].filter(Boolean).join(' / '), qty: rnd() > 0.8 ? 2 : 1, price: productPrice(p) }
  })
  const method: PaymentMethod = rnd() > 0.55 ? 'COD' : pick(['bKash', 'bKash', 'Nagad', 'SSLCOMMERZ'])
  const payment: PaymentStatus =
    status === 'cancelled' ? (method === 'COD' ? 'cod' : 'refunded') : status === 'returned' ? 'refunded' : method === 'COD' ? (status === 'delivered' ? 'paid' : 'cod') : i % 13 === 5 ? 'failed' : i % 7 === 3 ? 'pending' : 'paid'
  const c = initialCustomers[i % initialCustomers.length]
  const date = daysAgo(Math.floor(i * 0.8), int(9, 22), int(0, 59))
  const courier = ['shipped', 'delivered', 'returned'].includes(status) ? pick(couriers) : undefined
  return {
    id: `NX-${10520 - i}`,
    customerId: c.id,
    source,
    items,
    discount: rnd() > 0.8 ? 100 : 0,
    delivery: c.city === 'Dhaka' ? 70 : 130,
    payment,
    method,
    status,
    date,
    assignee: pick(['u3', 'u4', 'u5']),
    address: `House ${int(3, 88)}, Road ${int(1, 27)}, ${c.area}, ${c.city}`,
    courier,
    tracking: courier ? `${courier.slice(0, 2).toUpperCase()}${int(1000000, 9999999)}` : undefined,
    notes: i === 1 ? [{ by: 'Liza Khatun', text: 'Customer asked for gift wrapping.', at: daysAgo(0, 11) }] : [],
    timeline: tl(status, date),
  }
})
export const orderTotal = (o: Order) => o.items.reduce((a, it) => a + it.price * it.qty, 0) - o.discount + o.delivery

/* ---------- Conversations ---------- */
const m = (from: Message['from'], text: string, mins: number, extra: Partial<Message> = {}): Message => ({
  id: Math.random().toString(36).slice(2),
  from,
  text,
  at: minsAgo(mins),
  read: true,
  ...extra,
})
export const initialConversations: Conversation[] = [
  {
    id: 'cv1',
    customerId: 'c4',
    channel: 'messenger',
    status: 'open',
    unread: 2,
    assignee: 'u4',
    messages: [
      m('customer', 'Assalamu alaikum', 9),
      m('customer', 'Vai black color L size available? Price koto?', 2, { read: false }),
    ],
    ai: {
      language: 'Banglish',
      intent: 'Product Inquiry',
      entities: [
        { label: 'Color', value: 'Black', known: true },
        { label: 'Size', value: 'L', known: true },
        { label: 'Product', value: 'Unknown', known: false },
      ],
      action: 'Ask which product the customer is referring to.',
      draft: 'Walaikum assalam vai! Black L size kon product ta dekhchen janaben? Product er chobi ba link pathale stock ar price check kore janacchi.',
      alternatives: [
        'Walaikum assalam! Apni kon item er kotha bolchen? Screenshot ba post link dile ami ekhuni Black L er stock confirm kore dibo.',
        'Thank you for reaching out! Could you share which product you are interested in? I will confirm Black / L availability and price right away.',
      ],
    },
  },
  {
    id: 'cv2',
    customerId: 'c1',
    channel: 'instagram',
    status: 'open',
    unread: 1,
    assignee: 'u5',
    messages: [
      m('customer', 'Hi! Is the Jamdani saree in teal still available?', 64),
      m('agent', 'Hello Nusrat apu! Yes, teal is available. Sharing details below.', 58, { by: 'Nayeem Hasan', productId: 'p4' }),
      m('note', 'VIP customer — offer free delivery inside Dhaka.', 57, { by: 'Mitu Akter' }),
      m('customer', 'Can I get it delivered by Thursday? Need it for a wedding.', 12, { read: false }),
    ],
    ai: {
      language: 'English',
      intent: 'Delivery Timeline',
      entities: [
        { label: 'Product', value: 'Dhakai Jamdani Saree', known: true },
        { label: 'Color', value: 'Teal', known: true },
        { label: 'Deadline', value: 'Thursday', known: true },
      ],
      action: 'Confirm Dhaka express delivery window and offer to create the order.',
      draft: 'Absolutely, apu! If you confirm the order today, we can deliver inside Dhaka by Wednesday evening with express delivery. Shall I place the order for the Teal Jamdani?',
      alternatives: ['Yes, Thursday delivery is possible inside Dhaka if you confirm by today 6 PM. Would you like me to create the order now?'],
    },
  },
  {
    id: 'cv3',
    customerId: 'c7',
    channel: 'website',
    status: 'open',
    unread: 0,
    assignee: 'u4',
    messages: [
      m('customer', 'My order NX-10514 still shows processing. Kobe ship hobe?', 140),
      m('agent', 'Apu, apnar order ta aj courier e handover kora hobe. Tracking number SMS e pathiye dibo.', 120, { by: 'Liza Khatun' }),
      m('customer', 'Okay thank you', 118),
    ],
  },
  {
    id: 'cv4',
    customerId: 'c2',
    channel: 'messenger',
    status: 'open',
    unread: 3,
    messages: [
      m('customer', 'Oversized tee er combo offer ase?', 32, { read: false }),
      m('customer', '3 ta nile koto porbe?', 31, { read: false }),
      m('customer', 'Black, white, olive — L size', 30, { read: false }),
    ],
    ai: {
      language: 'Banglish',
      intent: 'Bulk / Combo Pricing',
      entities: [
        { label: 'Product', value: 'Oversized Drop-Shoulder Tee', known: true },
        { label: 'Quantity', value: '3', known: true },
        { label: 'Size', value: 'L', known: true },
      ],
      action: 'Share combo pricing per your configured offer rules; confirm stock for each color.',
      draft: 'Vai, 3 ta oversized tee (Black, White, Olive – L) nile combo price ৳1,950 (regular ৳2,070). Stock check kore confirm korchi — order confirm korben?',
      alternatives: ['3-piece combo te ৳120 discount pacchen vai — total ৳1,950 + delivery. Order korte chaile address ta diben?'],
    },
  },
  {
    id: 'cv5',
    customerId: 'c9',
    channel: 'instagram',
    status: 'open',
    unread: 0,
    assignee: 'u5',
    messages: [m('customer', 'Do you ship to Chattogram? How much is delivery?', 260), m('agent', 'Yes! Delivery to Chattogram is ৳130 and takes 2–3 days.', 250, { by: 'Nayeem Hasan' })],
  },
  {
    id: 'cv6',
    customerId: 'c11',
    channel: 'messenger',
    status: 'open',
    unread: 1,
    messages: [m('customer', 'Exchange korte chai, size choto hoise', 75, { read: false, attachment: 'photo_2291.jpg' })],
  },
  {
    id: 'cv7',
    customerId: 'c5',
    channel: 'website',
    status: 'resolved',
    unread: 0,
    assignee: 'u4',
    messages: [m('customer', 'Payment kora hoise bKash e', 1500), m('agent', 'Received, thank you apu! Order confirmed.', 1490, { by: 'Liza Khatun' })],
  },
  {
    id: 'cv8',
    customerId: 'c14',
    channel: 'messenger',
    status: 'resolved',
    unread: 0,
    assignee: 'u5',
    messages: [m('customer', 'Got the panjabi, quality is great!', 2900), m('agent', 'Shuney khushi holam vai! Thank you for shopping with Dhaka Threads.', 2880, { by: 'Nayeem Hasan' })],
  },
]

/* ---------- Analytics series ---------- */
export const revenueSeries = Array.from({ length: 30 }, (_, i) => {
  const d = new Date(NOW)
  d.setDate(d.getDate() - (29 - i))
  const weekend = d.getDay() === 5 || d.getDay() === 6
  const base = 42000 + i * 650 + (weekend ? 14000 : 0)
  const revenue = Math.round(base + Math.sin(i / 2.3) * 7000 + rnd() * 6000)
  return {
    date: d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
    revenue,
    prev: Math.round(revenue * (0.78 + rnd() * 0.12)),
    orders: Math.round(revenue / 1720),
  }
})

/* ---------- Marketing ---------- */
export type PostStatus = 'scheduled' | 'draft' | 'published' | 'failed'
export type Post = {
  id: string
  title: string
  caption: string
  productId?: string
  channel: 'facebook' | 'instagram'
  status: PostStatus
  date: string // yyyy-mm-dd
  time: string
}
const dstr = (offset: number) => {
  const d = new Date(NOW)
  d.setDate(d.getDate() + offset)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export const initialPosts: Post[] = [
  { id: 'po1', title: 'Kurti restock teaser', caption: 'Indigo is back. Limited sizes.', productId: 'p1', channel: 'facebook', status: 'published', date: dstr(-6), time: '20:00' },
  { id: 'po2', title: 'Panjabi lookbook', caption: 'Festive edit — fine cotton panjabi.', productId: 'p2', channel: 'instagram', status: 'published', date: dstr(-4), time: '19:30' },
  { id: 'po3', title: 'Tee combo offer', caption: 'Any 3 oversized tees for ৳1,950.', productId: 'p3', channel: 'facebook', status: 'failed', date: dstr(-2), time: '21:00' },
  { id: 'po4', title: 'Jamdani story', caption: 'Woven by hand in Rupganj.', productId: 'p4', channel: 'instagram', status: 'published', date: dstr(-1), time: '18:00' },
  { id: 'po5', title: 'Weekend linen drop', caption: 'Light layers for humid days.', productId: 'p6', channel: 'facebook', status: 'scheduled', date: dstr(1), time: '20:00' },
  { id: 'po6', title: 'Three-piece offer', caption: 'Lawn three-piece now ৳2,850.', productId: 'p7', channel: 'instagram', status: 'scheduled', date: dstr(2), time: '19:00' },
  { id: 'po7', title: 'Sandal craft reel', caption: 'Handstitched in Bhairab.', productId: 'p8', channel: 'instagram', status: 'draft', date: dstr(4), time: '17:00' },
  { id: 'po8', title: 'Customer review spotlight', caption: '“Quality is great!” — Sabbir', channel: 'facebook', status: 'scheduled', date: dstr(5), time: '20:30' },
  { id: 'po9', title: 'Hijab colour guide', caption: 'Four shades, one georgette.', productId: 'p9', channel: 'facebook', status: 'draft', date: dstr(8), time: '18:30' },
  { id: 'po10', title: 'Denim jacket weather', caption: 'Winter is coming to Dhaka.', productId: 'p5', channel: 'instagram', status: 'scheduled', date: dstr(11), time: '20:00' },
]

export type Campaign = {
  id: string
  name: string
  status: 'active' | 'paused' | 'learning' | 'draft' | 'completed'
  objective: 'Messages' | 'Sales' | 'Traffic' | 'Engagement' | 'Awareness'
  budget: number
  spend: number
  results: number
  impressions: number
  reach: number
  clicks: number
  orders: number
  revenue: number
  cprTrend: number[]
  productId?: string
}
export const initialCampaigns: Campaign[] = [
  { id: 'cm1', name: 'Kurti — Messenger Leads', status: 'active', objective: 'Messages', budget: 1500, spend: 18420, results: 842, impressions: 286000, reach: 121000, clicks: 6120, orders: 154, revenue: 262800, cprTrend: [19, 20, 21, 20, 22, 21, 22], productId: 'p1' },
  { id: 'cm2', name: 'Panjabi Festive — Sales', status: 'active', objective: 'Sales', budget: 2500, spend: 31600, results: 118, impressions: 412000, reach: 188000, clicks: 7400, orders: 118, revenue: 289100, cprTrend: [212, 226, 241, 255, 262, 270, 268], productId: 'p2' },
  { id: 'cm3', name: 'Tee Combo Retargeting', status: 'learning', objective: 'Sales', budget: 800, spend: 4200, results: 36, impressions: 62000, reach: 21000, clicks: 1580, orders: 36, revenue: 70200, cprTrend: [140, 128, 122, 118, 117, 115, 116], productId: 'p3' },
  { id: 'cm4', name: 'Jamdani Story — Awareness', status: 'paused', objective: 'Awareness', budget: 1000, spend: 9800, results: 154000, impressions: 214000, reach: 154000, clicks: 2100, orders: 9, revenue: 80100, cprTrend: [0.06, 0.06, 0.07, 0.06, 0.07, 0.07, 0.06], productId: 'p4' },
  { id: 'cm5', name: 'Three-Piece Lookalike', status: 'active', objective: 'Traffic', budget: 1200, spend: 12600, results: 5300, impressions: 198000, reach: 97000, clicks: 5300, orders: 41, revenue: 116850, cprTrend: [2.1, 2.2, 2.3, 2.4, 2.5, 2.4, 2.4], productId: 'p7' },
  { id: 'cm6', name: 'Winter Denim Teaser', status: 'completed', objective: 'Engagement', budget: 600, spend: 6000, results: 21400, impressions: 88000, reach: 54000, clicks: 1900, orders: 14, revenue: 41300, cprTrend: [0.3, 0.29, 0.28, 0.28, 0.27, 0.28, 0.28], productId: 'p5' },
]

/* ---------- Integrations ---------- */
export type IntegrationState = 'connected' | 'not_connected' | 'connecting' | 'failed'
export type Integration = {
  id: string
  name: string
  category: 'Channels' | 'Commerce' | 'Payments' | 'Couriers'
  desc: string
  status: IntegrationState
  lastSync?: string
  color: string
  label: string
}
export const initialIntegrations: Integration[] = [
  { id: 'messenger', name: 'Facebook Messenger', category: 'Channels', desc: 'Receive and reply to Page messages in Unified Inbox.', status: 'connected', lastSync: minsAgo(2), color: '#0866FF', label: 'M' },
  { id: 'instagram', name: 'Instagram', category: 'Channels', desc: 'Sync DMs, comments and product tags.', status: 'connected', lastSync: minsAgo(4), color: '#E1306C', label: 'IG' },
  { id: 'woocommerce', name: 'WooCommerce', category: 'Commerce', desc: 'Two-way sync for products, orders and inventory.', status: 'not_connected', color: '#7F54B3', label: 'Woo' },
  { id: 'shopify', name: 'Shopify', category: 'Commerce', desc: 'Import catalog and route orders into NexOps.', status: 'not_connected', color: '#5E8E3E', label: 'S' },
  { id: 'sslcommerz', name: 'SSLCOMMERZ', category: 'Payments', desc: 'Accept cards, bKash, Nagad and net banking online.', status: 'not_connected', color: '#1E4E9A', label: 'SSL' },
  { id: 'bkash', name: 'bKash Merchant', category: 'Payments', desc: 'Verify bKash payments against orders.', status: 'failed', lastSync: daysAgo(1), color: '#E2136E', label: 'bK' },
  { id: 'steadfast', name: 'Steadfast', category: 'Couriers', desc: 'Book parcels, track and reconcile COD.', status: 'connected', lastSync: minsAgo(18), color: '#0F9D58', label: 'SF' },
  { id: 'pathao', name: 'Pathao Courier', category: 'Couriers', desc: 'Same-day delivery inside Dhaka.', status: 'connected', lastSync: minsAgo(36), color: '#E8202A', label: 'P' },
  { id: 'redx', name: 'REDX', category: 'Couriers', desc: 'Nationwide delivery with doorstep COD.', status: 'not_connected', color: '#D61F26', label: 'RX' },
]

/* ---------- Notifications ---------- */
export type Notice = { id: string; title: string; body: string; at: string; read: boolean; kind: 'order' | 'inbox' | 'stock' | 'ai' | 'system'; route?: string }
export const initialNotices: Notice[] = [
  { id: 'n1', title: 'New Messenger inquiry', body: 'Rahim Ahmed asked about 3-4 years size · Auliro Kids.', at: minsAgo(2), read: false, kind: 'inbox', route: 'inbox' },
  { id: 'n2', title: 'Low stock: Indigo Block-Print Kurti', body: 'Black / L has 2 units left.', at: minsAgo(25), read: false, kind: 'stock', route: 'inventory' },
  { id: 'n3', title: '4 orders awaiting confirmation', body: 'Oldest pending order is 3 hours old.', at: minsAgo(48), read: false, kind: 'order', route: 'orders' },
  { id: 'n4', title: 'AI insight available', body: 'Cost per order rose 26% on “Panjabi Festive — Sales”.', at: minsAgo(120), read: true, kind: 'ai', route: 'ads' },
  { id: 'n5', title: 'bKash Merchant connection failed', body: 'Re-authenticate to resume payment verification.', at: daysAgo(1, 9), read: true, kind: 'system', route: 'integrations' },
]

export const activityLog = [
  { who: 'Liza Khatun', what: 'confirmed order NX-10517', at: minsAgo(6) },
  { who: 'Mitu Akter', what: 'changed AI tone to “Friendly”', at: minsAgo(40) },
  { who: 'Sohel Rana', what: 'booked 6 parcels with Steadfast', at: minsAgo(95) },
  { who: 'Nayeem Hasan', what: 'resolved conversation with Sabbir Rahman', at: minsAgo(170) },
  { who: 'Rafiq Islam', what: 'invited Priya Das as Viewer', at: daysAgo(2, 15) },
  { who: 'Mitu Akter', what: 'adjusted stock of Georgette Hijab (+40)', at: daysAgo(2, 11) },
]

export const workspaces = [
  { id: 'w1', name: 'Dhaka Threads', plan: 'Growth', color: '#5B5FEF', initials: 'DT' },
  { id: 'w2', name: 'Gadget Haat BD', plan: 'Starter', color: '#0EA5E9', initials: 'GH' },
  { id: 'w3', name: 'Bazar Basket', plan: 'Starter', color: '#16A34A', initials: 'BB' },
]
