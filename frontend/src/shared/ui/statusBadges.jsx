import { PenLine, Plug, Store } from 'lucide-react';
import { capitalize } from '../lib/format.js';
import { Badge } from './Badge.jsx';
import { MessengerMark } from './brand.jsx';

const ORDER_TONES = {
  pending: 'warning',
  confirmed: 'info',
  processing: 'primary',
  shipped: 'primary',
  delivered: 'success',
  cancelled: 'neutral',
  returned: 'danger',
};

const PAYMENT = {
  paid: ['success', 'Paid'],
  cod: ['warning', 'COD due'],
  pending: ['warning', 'Awaiting payment'],
  refunded: ['neutral', 'Refunded'],
  void: ['neutral', 'Void'],
};

const CUSTOMER = {
  vip: ['primary', 'VIP'],
  returning: ['success', 'Returning'],
  new: ['info', 'New'],
  'at-risk': ['danger', 'At risk'],
};

export function OrderStatusBadge({ status }) {
  return (
    <Badge tone={ORDER_TONES[status]} dot>
      {capitalize(status)}
    </Badge>
  );
}

export function PaymentBadge({ payment }) {
  const [tone, label] = PAYMENT[payment];
  return <Badge tone={tone}>{label}</Badge>;
}

export function CustomerStatusBadge({ status }) {
  const [tone, label] = CUSTOMER[status];
  return <Badge tone={tone}>{label}</Badge>;
}

export function StockBadge({ stock, lowAt }) {
  if (stock === 0) return <Badge tone="danger">Out of stock</Badge>;
  if (stock <= lowAt) return <Badge tone="warning">Low stock</Badge>;
  return <Badge tone="success">In stock</Badge>;
}

const SOURCES = {
  messenger: [MessengerMark, 'Messenger'],
  storefront: [Store, 'Storefront'],
  external: [Plug, 'External'],
  manual: [PenLine, 'Manual'],
};

/** Where an order came from: the storefront, an external store, Messenger or manual entry. */
export function SourceLabel({ source }) {
  const [Icon, label] = SOURCES[source] ?? SOURCES.manual;
  return (
    <span className="flex items-center gap-1.5 text-muted">
      <Icon className="size-3.5" aria-hidden="true" />
      {label}
    </span>
  );
}
