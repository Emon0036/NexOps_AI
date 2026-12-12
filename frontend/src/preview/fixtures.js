/**
 * PREVIEW FIXTURES. The only source of sample data in the app.
 *
 * Everything here is fictional demo content adapted from the Figma Make reference. It is not
 * loaded from any API, is never sent anywhere, and must never be imported by real services.
 * Screens that use it are labelled "Preview" in the UI. Business identity, membership and team are real from Phase 04; module data replaces the rest
 * in later phases.
 */

// Deterministic pseudo-random numbers so figures are stable across reloads and test runs.
function createRandom(seed) {
  let state = seed;
  const next = () => {
    state = (state * 16807) % 2147483647;
    return (state - 1) / 2147483646;
  };
  return {
    next,
    int: (min, max) => Math.floor(min + next() * (max - min + 1)),
    pick: (list) => list[Math.floor(next() * list.length)],
  };
}

const NOW = Date.now();
const minutesAgo = (minutes) => new Date(NOW - minutes * 60000).toISOString();
const daysAgo = (days, hour = 10, minute = 0) => {
  const date = new Date(NOW);
  date.setDate(date.getDate() - days);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
};

/* ---------------- Team ---------------- */

const team = [
  {
    id: 'u1',
    name: 'Rafiq Islam',
    email: 'rafiq@example.com',
    role: 'owner',
    status: 'active',
    lastActive: minutesAgo(1),
    hue: 238,
  },
  {
    id: 'u2',
    name: 'Mitu Akter',
    email: 'mitu@example.com',
    role: 'manager',
    status: 'active',
    lastActive: minutesAgo(14),
    hue: 330,
  },
  {
    id: 'u3',
    name: 'Sohel Rana',
    email: 'sohel@example.com',
    role: 'manager',
    status: 'active',
    lastActive: minutesAgo(55),
    hue: 160,
  },
  {
    id: 'u4',
    name: 'Liza Khatun',
    email: 'liza@example.com',
    role: 'agent',
    status: 'active',
    lastActive: minutesAgo(3),
    hue: 20,
  },
  {
    id: 'u5',
    name: 'Nayeem Hasan',
    email: 'nayeem@example.com',
    role: 'agent',
    status: 'active',
    lastActive: minutesAgo(180),
    hue: 200,
  },
  {
    id: 'u6',
    name: 'Priya Das',
    email: 'priya@example.com',
    role: 'viewer',
    status: 'invited',
    lastActive: daysAgo(2),
    hue: 280,
  },
];

/* ---------------- Products ---------------- */

function buildProducts(random) {
  const make = (id, name, sku, category, price, tint, sizes, colors, extra = {}) => ({
    id,
    name,
    sku,
    category,
    price,
    cost: Math.round(price * 0.52),
    status: 'active',
    tint,
    lowStockAt: 5,
    sold: random.int(40, 420),
    variants: colors.flatMap((color) =>
      sizes.map((size) => {
        const roll = random.next();
        const stock = roll < 0.1 ? 0 : roll < 0.24 ? random.int(1, 4) : random.int(6, 38);
        return {
          id: `${sku}-${color}-${size}`,
          color,
          size,
          stock,
          sku: `${sku}-${color.slice(0, 2).toUpperCase()}${size}`,
        };
      }),
    ),
    ...extra,
  });

  const products = [
    make(
      'p1',
      'Indigo Block-Print Kurti',
      'DT-KUR-01',
      "Women's Wear",
      1850,
      '#4F55C9',
      ['S', 'M', 'L', 'XL'],
      ['Indigo', 'Black'],
      { discountPrice: 1650, sold: 486 },
    ),
    make(
      'p2',
      'Premium Cotton Panjabi',
      'DT-PNJ-02',
      "Men's Wear",
      2450,
      '#A47E4B',
      ['M', 'L', 'XL'],
      ['Off-white', 'Maroon'],
      { sold: 392 },
    ),
    make(
      'p3',
      'Oversized Drop-Shoulder Tee',
      'DT-TEE-03',
      "Men's Wear",
      690,
      '#1F2937',
      ['M', 'L', 'XL'],
      ['Black', 'White', 'Olive'],
      { sold: 618 },
    ),
    make(
      'p4',
      'Dhakai Jamdani Saree',
      'DT-SAR-04',
      'Sarees',
      8900,
      '#B4335A',
      ['Free'],
      ['Crimson', 'Teal', 'Ivory'],
      { sold: 74 },
    ),
    make(
      'p5',
      'Washed Denim Jacket',
      'DT-JKT-05',
      "Men's Wear",
      2950,
      '#3B6EA5',
      ['M', 'L', 'XL'],
      ['Light Blue', 'Dark Blue'],
    ),
    make(
      'p6',
      'Relaxed Linen Shirt',
      'DT-SHT-06',
      "Men's Wear",
      1650,
      '#5E7D63',
      ['M', 'L', 'XL'],
      ['Sage', 'Sand'],
    ),
    make(
      'p7',
      'Lawn Three-Piece Set',
      'DT-3PC-07',
      "Women's Wear",
      3200,
      '#B5536B',
      ['S', 'M', 'L'],
      ['Rose', 'Mint'],
      { discountPrice: 2850 },
    ),
    make(
      'p8',
      'Handstitched Leather Sandal',
      'DT-SND-08',
      'Footwear',
      1450,
      '#8B5A3C',
      ['40', '41', '42', '43'],
      ['Tan', 'Brown'],
    ),
    make(
      'p9',
      'Georgette Hijab',
      'DT-HJB-09',
      'Accessories',
      450,
      '#6B5F8A',
      ['Free'],
      ['Mauve', 'Black', 'Beige'],
    ),
    make(
      'p10',
      'Kids Festive Panjabi',
      'DT-KPN-10',
      'Kids',
      1250,
      '#A87A1F',
      ['4Y', '6Y', '8Y'],
      ['Mustard', 'Sky'],
      { status: 'draft' },
    ),
    make(
      'p11',
      'Stretch Chino Pant',
      'DT-CHN-11',
      "Men's Wear",
      1550,
      '#6B7280',
      ['30', '32', '34'],
      ['Khaki', 'Navy'],
    ),
    make(
      'p12',
      'Canvas Market Tote',
      'DT-TOT-12',
      'Accessories',
      850,
      '#77744F',
      ['Free'],
      ['Natural', 'Black'],
      { status: 'archived' },
    ),
  ];
  // Keep the demo story consistent: Black / L kurti is nearly sold out.
  products[0].variants.forEach((variant) => {
    if (variant.color === 'Black' && variant.size === 'L') variant.stock = 2;
    if (variant.color === 'Indigo' && variant.size === 'M') variant.stock = 0;
  });
  return products;
}

export const productStock = (product) => product.variants.reduce((sum, v) => sum + v.stock, 0);
export const productPrice = (product) => product.discountPrice ?? product.price;

/* ---------------- Customers ---------------- */

function buildCustomers(random) {
  const people = [
    ['Nusrat Jahan', 'Dhaka', 'Dhanmondi'],
    ['Tanvir Ahmed', 'Dhaka', 'Mirpur 10'],
    ['Farhana Akter', 'Chattogram', 'GEC Circle'],
    ['Rakibul Hasan', 'Dhaka', 'Uttara'],
    ['Sadia Islam', 'Sylhet', 'Zindabazar'],
    ['Mehedi Hasan', 'Gazipur', 'Tongi'],
    ['Anika Rahman', 'Dhaka', 'Bashundhara'],
    ['Shakil Khan', 'Rajshahi', 'Shaheb Bazar'],
    ['Tasnim Chowdhury', 'Chattogram', 'Khulshi'],
    ['Imran Hossain', 'Khulna', 'Sonadanga'],
    ['Jannatul Ferdous', 'Narayanganj', 'Chashara'],
    ['Arif Mahmud', 'Cumilla', 'Kandirpar'],
    ['Rumana Begum', 'Dhaka', 'Mohammadpur'],
    ['Sabbir Rahman', 'Dhaka', 'Banani'],
    ['Lamia Haque', 'Barishal', 'Sadar Road'],
    ['Fahim Morshed', 'Dhaka', 'Badda'],
  ];
  const tags = [
    'Repeat buyer',
    'Prefers bKash',
    'Gift orders',
    'Price sensitive',
    'Eid shopper',
    'Size L',
  ];
  return people.map(([name, city, area], index) => ({
    id: `c${index + 1}`,
    name,
    city,
    area,
    phone: `01${random.pick(['7', '8', '9', '5'])}${random.int(10, 99)}-•••-${random.int(100, 999)}`,
    tags: index % 3 === 0 ? [random.pick(tags)] : [],
    status: index < 3 ? 'vip' : index % 5 === 4 ? 'at-risk' : index > 12 ? 'new' : 'returning',
    hue: random.int(0, 360),
    notes: index === 0 ? ['Prefers evening delivery after 6 PM.'] : [],
  }));
}

/* ---------------- Orders ---------------- */

export const ORDER_STATUSES = [
  'pending',
  'confirmed',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
  'returned',
];

function buildOrders(random, products, customers) {
  const weighted = [
    'pending',
    'confirmed',
    'processing',
    'shipped',
    'shipped',
    'delivered',
    'delivered',
    'delivered',
    'delivered',
    'cancelled',
    'returned',
  ];
  const sources = ['messenger', 'messenger', 'messenger', 'manual'];
  return Array.from({ length: 38 }, (_, index) => {
    const status = index < 4 ? 'pending' : random.pick(weighted);
    const customer = customers[index % customers.length];
    const lineCount = random.next() > 0.7 ? 2 : 1;
    const items = Array.from({ length: lineCount }, () => {
      const product = random.pick(products.slice(0, 9));
      const variant = random.pick(product.variants);
      return {
        productId: product.id,
        variant: `${variant.color} / ${variant.size}`,
        qty: random.next() > 0.8 ? 2 : 1,
        price: productPrice(product),
      };
    });
    const method = random.next() > 0.55 ? 'COD' : random.pick(['bKash', 'Nagad']);
    let payment;
    if (status === 'cancelled' || status === 'returned')
      payment = method === 'COD' ? 'void' : 'refunded';
    else if (method === 'COD') payment = status === 'delivered' ? 'paid' : 'cod';
    else payment = index % 7 === 3 ? 'pending' : 'paid';
    return {
      id: `NX-${10520 - index}`,
      customerId: customer.id,
      source: random.pick(sources),
      items,
      delivery: customer.city === 'Dhaka' ? 70 : 130,
      discount: random.next() > 0.8 ? 100 : 0,
      method,
      payment,
      status,
      date: daysAgo(Math.floor(index * 0.8), random.int(9, 22), random.int(0, 59)),
      assigneeId: random.pick(['u3', 'u4', 'u5']),
    };
  });
}

export const orderTotal = (order) =>
  order.items.reduce((sum, item) => sum + item.price * item.qty, 0) -
  order.discount +
  order.delivery;

/* ---------------- Conversations (Messenger preview) ---------------- */

const message = (from, text, minutes, extra = {}) => ({
  id: `${from}-${minutes}-${text.length}`,
  from,
  text,
  at: minutesAgo(minutes),
  ...extra,
});

function buildConversations() {
  return [
    {
      id: 'cv1',
      customerId: 'c4',
      status: 'open',
      unread: 2,
      assigneeId: 'u4',
      starred: false,
      messages: [
        message('customer', 'Assalamu alaikum', 9),
        message('customer', 'Vai black color L size available? Price koto?', 2),
      ],
      suggestion: {
        language: 'Banglish',
        intent: 'Product inquiry',
        facts: [
          { label: 'Color · Black', known: true },
          { label: 'Size · L', known: true },
          { label: 'Product not identified', known: false },
        ],
        reply:
          'Walaikum assalam vai! Black L size kon product ta dekhchen janaben? Product er chobi ba link pathale stock ar price check kore janacchi.',
        reason:
          'The product is not identified, so the reply asks a clarifying question and states no price or stock.',
      },
    },
    {
      id: 'cv2',
      customerId: 'c1',
      status: 'open',
      unread: 1,
      assigneeId: 'u5',
      starred: true,
      messages: [
        message('customer', 'Hi! Is the Jamdani saree in teal still available?', 64),
        message('agent', 'Hello apu! Yes, teal is available. Sharing details below.', 58, {
          by: 'Nayeem Hasan',
          productId: 'p4',
        }),
        message('note', 'VIP customer — offer free delivery inside Dhaka.', 57, {
          by: 'Mitu Akter',
        }),
        message('customer', 'Can I get it delivered by Thursday? Need it for a wedding.', 12),
      ],
      suggestion: {
        language: 'English',
        intent: 'Delivery timeline',
        facts: [
          { label: 'Dhakai Jamdani Saree', known: true },
          { label: 'Color · Teal', known: true },
          { label: 'Deadline · Thursday', known: true },
        ],
        reply:
          'Absolutely, apu! If you confirm the order today, we can usually deliver inside Dhaka within 1–2 days. Shall I prepare the order for the Teal Jamdani?',
        reason:
          'Delivery promises must match your real courier settings before this could be sent.',
      },
    },
    {
      id: 'cv3',
      customerId: 'c7',
      status: 'pending',
      unread: 0,
      assigneeId: 'u4',
      starred: false,
      messages: [
        message('customer', 'My order NX-10514 still shows processing. Kobe ship hobe?', 140),
        message('agent', 'Apu, apnar order ta aj courier e handover kora hobe.', 120, {
          by: 'Liza Khatun',
        }),
        message('customer', 'Okay thank you', 118),
      ],
    },
    {
      id: 'cv4',
      customerId: 'c2',
      status: 'open',
      unread: 3,
      starred: false,
      messages: [
        message('customer', 'Oversized tee er combo offer ase?', 32),
        message('customer', '3 ta nile koto porbe?', 31),
        message('customer', 'Black, white, olive — L size', 30),
      ],
    },
    {
      id: 'cv5',
      customerId: 'c9',
      status: 'pending',
      unread: 0,
      assigneeId: 'u5',
      starred: false,
      messages: [
        message('customer', 'Do you ship to Chattogram? How much is delivery?', 260),
        message('agent', 'Yes! Delivery to Chattogram is ৳130 and takes 2–3 days.', 250, {
          by: 'Nayeem Hasan',
        }),
      ],
    },
    {
      id: 'cv6',
      customerId: 'c11',
      status: 'open',
      unread: 1,
      starred: false,
      messages: [message('customer', 'আপু কালারটা কি আসল ছবির মতোই?', 75)],
    },
    {
      id: 'cv7',
      customerId: 'c5',
      status: 'resolved',
      unread: 0,
      assigneeId: 'u4',
      starred: false,
      messages: [
        message('customer', 'Payment kora hoise bKash e', 1500),
        message('agent', 'Received, thank you apu! Order confirmed.', 1490, { by: 'Liza Khatun' }),
      ],
    },
    {
      id: 'cv8',
      customerId: 'c14',
      status: 'resolved',
      unread: 0,
      assigneeId: 'u5',
      starred: false,
      messages: [
        message('customer', 'Got the panjabi, quality is great!', 2900),
        message('agent', 'Shuney khushi holam vai! Thank you for shopping with us.', 2880, {
          by: 'Nayeem Hasan',
        }),
      ],
    },
  ];
}

/* ---------------- Trends and insights ---------------- */

function buildRevenueSeries(random) {
  return Array.from({ length: 30 }, (_, index) => {
    const date = new Date(NOW);
    date.setDate(date.getDate() - (29 - index));
    const weekend = date.getDay() === 5 || date.getDay() === 6;
    const revenue = Math.round(
      42000 +
        index * 650 +
        (weekend ? 14000 : 0) +
        Math.sin(index / 2.3) * 7000 +
        random.next() * 6000,
    );
    return {
      date: date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
      revenue,
      previous: Math.round(revenue * (0.78 + random.next() * 0.12)),
      orders: Math.round(revenue / 1720),
    };
  });
}

const insights = [
  {
    id: 'i1',
    title: 'Inquiries for Indigo Block-Print Kurti up 38% this week',
    evidence: '312 inquiries · 41 in last 24h',
    route: 'products',
  },
  {
    id: 'i2',
    title: 'Size L of the Black Kurti is running low',
    evidence: '2 units left · about 1 day of cover',
    route: 'inventory',
  },
  {
    id: 'i3',
    title: 'Pending orders are waiting for confirmation',
    evidence: 'Oldest pending order is 3 hours old',
    route: 'orders',
  },
];

/* ---------------- Assembly ---------------- */

let cache = null;

/**
 * The single sample dataset shown in sections whose real modules are not built yet (orders,
 * products, inbox, ...). It is the same fictional shop in every business and is always shown
 * with a "sample data" banner. Business identity, roles, team and settings are real (API).
 */
export function getSampleData() {
  if (!cache) {
    const random = createRandom(42);
    const products = buildProducts(random);
    const customers = buildCustomers(random);
    cache = Object.freeze({
      products,
      customers,
      orders: buildOrders(random, products, customers),
      conversations: buildConversations(),
      revenueSeries: buildRevenueSeries(random),
      insights,
      team,
    });
  }
  return cache;
}
