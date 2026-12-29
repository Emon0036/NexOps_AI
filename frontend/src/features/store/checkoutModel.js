import { MAX_QTY } from './cart.js';

export const STEPS = ['Shipping', 'Delivery', 'Payment', 'Review'];

export const EMPTY_FORM = {
  name: '',
  phone: '',
  email: '',
  line: '',
  city: '',
  area: '',
  note: '',
};

/** Server error paths, as the shipping step names its fields. */
const SERVER_FIELDS = {
  'contact.name': 'name',
  'contact.phone': 'phone',
  'contact.email': 'email',
  'address.line': 'line',
  'address.city': 'city',
  'address.area': 'area',
  note: 'note',
};

export function fromServerFields(fields) {
  const out = {};
  for (const [path, message] of Object.entries(fields))
    if (SERVER_FIELDS[path]) out[SERVER_FIELDS[path]] = message;
  return out;
}

/** The same rules the server applies, so a mistake shows on the step where it was made. */
export function shippingErrors(form) {
  const errors = {};
  if (form.name.trim().length < 2) errors.name = 'Enter your name.';
  if (!/^\+?[0-9]{6,15}$/.test(form.phone.replace(/[\s().-]/g, '')))
    errors.phone = 'Enter a valid phone number.';
  if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()))
    errors.email = 'Enter a valid email address.';
  if (form.line.trim().length < 5) errors.line = 'Enter your address.';
  if (form.city.trim().length < 2) errors.city = 'Enter your city.';
  return errors;
}

/** One product bought straight from its page (`?buy=slug&qty=2`); the cart is left alone. */
export function buyNowLine(params) {
  const slug = params.get('buy') ?? '';
  if (slug.length > 160 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return null;
  const quantity = Math.min(MAX_QTY, Math.max(1, Math.trunc(Number(params.get('qty'))) || 1));
  return { slug, quantity };
}

export const buyNowPath = (store, slug, quantity) =>
  `/store/${store}/checkout?buy=${encodeURIComponent(slug)}&qty=${quantity}`;

export const optionText = (options) =>
  Object.entries(options ?? {})
    .map(([name, value]) => `${name}: ${value}`)
    .join(', ');

const COUPON_REASONS = {
  unknown_code: "We don't recognise that code.",
  not_started: "This code isn't active yet.",
  expired: 'This code has expired.',
  used_up: 'This code has been fully used.',
  customer_limit: 'You have already used this code.',
  sign_in: 'Sign in to use this code.',
  no_eligible_items: "This code doesn't apply to these items.",
  min_spend: 'Your items are below the minimum spend for this code.',
  better_offer_applied: 'A better offer is already applied.',
};

export const couponProblem = (reason) => COUPON_REASONS[reason] ?? "This code can't be used here.";
