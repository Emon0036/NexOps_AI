import { businesses, productPriceOf, variantLabel, type IConversation, type IProduct, type IVariant, type Account } from '../../data/inbox'
import { fmtBDT } from '../../lib/utils'

export type Lang = 'Bangla' | 'Banglish' | 'English'
export type Analysis = {
  language: Lang
  intent: string
  color?: string
  size?: string
  product?: IProduct
  variant?: IVariant
  action: string
  source: string
  sourceCount: number
  replies: string[] // ordered variants: regenerate cycles through them
  grounded: boolean // true only when a catalog fact is used in the reply
}

const COLORS = ['black', 'white', 'pink', 'yellow', 'navy', 'blue', 'olive', 'red', 'green', 'maroon', 'mint', 'peach', 'rose nude', 'silver', 'mauve', 'grey', 'sage', 'sand']
const BANGLISH = /\b(vai|bhai|apu|apa|koto|kto|ache|achhe|lagbe|hobe|korte|chai|jonno|ekta|kobe|din|dam|dibo|kora|jabe|ta|ki|na|ami|amar)\b/i
const cap = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase())

export function detectLanguage(t: string): Lang {
  if (/[\u0980-\u09FF]/.test(t)) return 'Bangla'
  return BANGLISH.test(t) ? 'Banglish' : 'English'
}

function extractSize(t: string): string | undefined {
  const age = t.match(/(\d{1,2})\s?-\s?(\d{1,2})\s?(years?|yrs?|y|months?|m)\b/i)
  if (age) return `${age[1]}-${age[2]}${/^m/i.test(age[3]) ? 'M' : 'Y'}`
  const sz = t.match(/\b(XXL|XL|XS|S|M|L)\b/) // uppercase only — avoids matching ordinary words
  if (sz) return sz[1]
  const num = t.match(/\bsize\s*(\d{2})\b/i)
  return num?.[1]
}

export function analyze(conv: IConversation, catalog: IProduct[], account: Account): Analysis {
  const biz = businesses.find((b) => b.id === account.businessId)!
  const custMsgs = conv.messages.filter((m) => m.from === 'customer')
  const last = custMsgs.at(-1)
  const recent = custMsgs.slice(-4)
  const text = recent.map((m) => m.text).join(' ')
  const lang = detectLanguage(last?.text || text)
  const lower = text.toLowerCase()

  // Product: explicit reference first, then keyword match — only inside THIS business's catalog.
  const refId = [...recent].reverse().find((m) => m.productId && catalog.some((p) => p.id === m.productId))?.productId
  const keyword = (p: IProduct) => p.name.toLowerCase().split(/\s+/).filter((w) => w.length > 3 && !['with', 'pack', 'set'].includes(w)).some((w) => lower.includes(w.replace(/[^a-z]/g, '')))
  const product = (refId && catalog.find((p) => p.id === refId)) || catalog.find(keyword)

  const color = COLORS.find((c) => new RegExp(`\\b${c}\\b`, 'i').test(text))
  const size = extractSize(text)
  const wantsPrice = /price|koto|kto|dam|দাম|কত|cost|how much/i.test(text)
  const wantsAvail = /avail|ache|achhe|stock|size|color|colour|আছে|সাইজ|কালার|shade/i.test(text)
  const wantsDelivery = /deliver|courier|din lagbe|ডেলিভারি/i.test(text)
  const wantsWarranty = /warranty|ওয়ারেন্টি|guarantee/i.test(text)
  const wantsExchange = /exchange|return|refund|ফেরত/i.test(text)
  const wantsOrder = /order korte|order dibo|nite chai|নিতে চাই|want to order|place an order/i.test(text)

  const intent = wantsExchange ? 'Exchange / return request' : wantsWarranty ? 'Warranty inquiry' : wantsOrder ? 'Purchase intent' : wantsAvail && wantsPrice ? 'Availability & price inquiry' : wantsAvail ? 'Product availability inquiry' : wantsPrice ? 'Price inquiry' : wantsDelivery ? 'Delivery inquiry' : 'General inquiry'

  // Resolve variant against the catalog (never guessed)
  const norm = (s?: string) => s?.toLowerCase().replace(/\s/g, '')
  const matches = product?.variants.filter((v) => (!color || norm(v.color) === norm(color)) && (!size || norm(v.size) === norm(size))) ?? []
  const variant = product && (color || size) && matches.length === 1 ? matches[0] : undefined
  const needsOptions = !!product && !variant && (wantsAvail || wantsOrder) && product.variants.length > 1
  const aprefix = /apu|apa|আপু/i.test(text) ? 'apu' : 'vai'
  const bn = aprefix === 'apu' ? 'আপু' : 'ভাই'
  const desc = { bn: [color && `${cap(color)} কালার`, size && `${size} সাইজ`].filter(Boolean).join(' ') || 'তথ্য', bl: [color && cap(color), size && `${size} size`].filter(Boolean).join(' ') || 'details', en: [color && cap(color), size && `size ${size}`].filter(Boolean).join(', ') }
  const stockNote = (v: IVariant, l: 'bn' | 'bl' | 'en') => (v.stock <= 3 ? { bn: ` (মাত্র ${v.stock}টি বাকি)`, bl: ` (shudhu ${v.stock} ta baki)`, en: ` (only ${v.stock} left)` }[l] : '')
  const price = product ? fmtBDT(productPriceOf(product)) : ''
  const disc = product?.discountPrice ? { bn: ` (রেগুলার ${fmtBDT(product.price)})`, bl: ` (regular ${fmtBDT(product.price)})`, en: ` (regular ${fmtBDT(product.price)})` } : { bn: '', bl: '', en: '' }

  let replies: [string, string, string]
  let action: string
  let grounded = true
  if (wantsExchange) {
    replies = [`জি ${bn}, এক্সচেঞ্জ করা যাবে। অর্ডার আইডি আর প্রোডাক্টের একটি ছবি পাঠালে প্রসেস শুরু করছি।`, `Ji ${aprefix}, exchange kora jabe. Order ID ar product er chobi pathale process shuru korbo.`, `Sure, we can help with an exchange. Please share your order ID and a photo of the item.`]
    action = 'Ask for the order ID and a photo before starting an exchange.'
    grounded = false
  } else if (wantsWarranty && product) {
    const w = product.warranty
    replies = w
      ? [`${product.name} এ ${w} আছে। দাম ${price}${disc.bn}। অর্ডার করতে চাইলে নাম, ফোন নম্বর ও ঠিকানা দিন।`, `${product.name} e ${w} ache. Dam ${price}${disc.bl}. Order korte chaile naam, phone ar address din.`, `${product.name} comes with a ${w}. Price: ${price}${disc.en}. Share your name, phone and address to order.`]
      : [`${product.name} এর ওয়ারেন্টি তথ্য আমাদের টিমের কাছ থেকে নিশ্চিত করে জানাচ্ছি।`, `${product.name} er warranty info team theke confirm kore janacchi.`, `I'll confirm the warranty details for ${product.name} with our team and get back to you.`]
    action = w ? 'Share the warranty terms from the product record.' : 'Warranty is not in the catalog — confirm with the team instead of guessing.'
    grounded = !!w
  } else if (!product && (wantsAvail || wantsPrice || wantsOrder || wantsWarranty)) {
    replies = [`জি ${bn}, কোন প্রোডাক্টটির ${desc.bn} জানতে চাচ্ছেন? প্রোডাক্টের ছবি বা নামটি দিলে চেক করে জানাতে পারব।`, `Ji ${aprefix}, kon product er ${desc.bl} jante chachchen? Product er chobi ba naam dile check kore janate parbo.`, `Hi! Which product are you asking about${desc.en ? ` (${desc.en})` : ''}? Please share a photo or the product name and I'll check for you.`]
    action = 'Ask which product the customer means.'
    grounded = false
  } else if (product && needsOptions) {
    const colors = [...new Set(product.variants.map((v) => v.color).filter(Boolean))].join(', ')
    const sizes = [...new Set(product.variants.map((v) => v.size).filter(Boolean))].join(', ')
    const opts = [colors && `কালার: ${colors}`, sizes && `সাইজ: ${sizes}`].filter(Boolean).join(' · ')
    replies = [`${product.name} এর দাম ${price}${disc.bn}। ${opts}। কোনটি লাগবে জানালে স্টক চেক করে দিচ্ছি।`, `${product.name} er dam ${price}${disc.bl}. ${opts.replace('কালার', 'Color').replace('সাইজ', 'Size')}. Konta lagbe janale stock check kore dibo.`, `${product.name} is ${price}${disc.en}. ${opts.replace('কালার', 'Colors').replace('সাইজ', 'Sizes')}. Tell me which one you'd like and I'll check stock.`]
    action = 'Offer the available options and ask which color/size the customer wants.'
  } else if (product && variant) {
    const label = variantLabel(variant)
    if (variant.stock > 0) {
      replies = [`জি ${bn}, ${product.name} (${label}) available আছে${stockNote(variant, 'bn')}। দাম ${price}${disc.bn}। অর্ডার করতে নাম, ফোন নম্বর ও ঠিকানা দিন।`, `Ji ${aprefix}, ${product.name} (${label}) available ache${stockNote(variant, 'bl')}. Dam ${price}${disc.bl}. Order korte naam, phone ar address din.`, `Yes, ${product.name} (${label}) is available${stockNote(variant, 'en')}. Price: ${price}${disc.en}. Please share your name, phone and address to place the order.`]
      action = 'Confirm availability and price from the catalog, then offer to create the order.'
    } else {
      const alt = product.variants.filter((v) => v.stock > 0).slice(0, 3).map(variantLabel).join(', ')
      replies = [`দুঃখিত ${bn}, ${product.name} (${label}) এখন স্টকে নেই।${alt ? ` বর্তমানে আছে: ${alt}।` : ''}`, `Sorry ${aprefix}, ${product.name} (${label}) ekhon stock e nai.${alt ? ` Ache: ${alt}.` : ''}`, `Sorry, ${product.name} (${label}) is out of stock right now.${alt ? ` Currently available: ${alt}.` : ''}`]
      action = 'Tell the customer it is out of stock and suggest in-stock alternatives.'
    }
  } else if (product && wantsPrice) {
    replies = [`${product.name} এর দাম ${price}${disc.bn}।`, `${product.name} er dam ${price}${disc.bl}.`, `The ${product.name} is ${price}${disc.en}.`]
    action = 'Share the catalog price.'
  } else if (wantsDelivery) {
    replies = [`ঢাকার ভেতরে ডেলিভারি চার্জ ৳৭০ এবং ঢাকার বাইরে ৳১৩০। সাধারণত ২–৩ দিনের মধ্যে পৌঁছে যায়।`, `Dhaka er bhitore delivery ৳70, baire ৳130. Shadharonoto 2–3 diner moddhe pouchhe jay.`, `Delivery is ৳70 inside Dhaka and ৳130 outside, usually within 2–3 days.`]
    action = 'Share delivery charges from store settings.'
    grounded = false
  } else {
    replies = [`ধন্যবাদ ${bn}! আপনি কোন প্রোডাক্ট সম্পর্কে জানতে চাচ্ছেন একটু জানাবেন?`, `Thanks ${aprefix}! Apni kon product somporke jante chan ektu janaben?`, `Thanks for reaching out! Could you tell me which product you're interested in?`]
    action = 'Ask a clarifying question — not enough information to answer.'
    grounded = false
  }
  // Order variants: start with the customer's own language, then cycle.
  const order = lang === 'English' ? [2, 1, 0] : lang === 'Banglish' ? [0, 1, 2] : [0, 2, 1]
  return {
    language: lang, intent, color: color && cap(color), size, product, variant, action,
    source: `${biz.name} Product Catalog`, sourceCount: catalog.length, replies: order.map((i) => replies[i]), grounded,
  }
}
