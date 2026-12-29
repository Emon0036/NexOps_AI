/** The path of an order the shopper sees; pickup orders use other words at the end. */
export const PROGRESS = [
  { status: 'pending', label: 'Placed' },
  { status: 'confirmed', label: 'Confirmed' },
  { status: 'processing', label: 'Packed' },
  { status: 'shipped', label: 'On the way', pickup: 'Ready' },
  { status: 'delivered', label: 'Delivered', pickup: 'Collected' },
];

export const shortDate = (iso) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
export const longDate = (iso) => new Date(iso).toLocaleDateString('en-GB', { dateStyle: 'medium' });

/** The shopper's word for an order status. */
export function statusLabel(status) {
  const step = PROGRESS.find((s) => s.status === status);
  return step?.label ?? { cancelled: 'Cancelled', returned: 'Returned' }[status] ?? status;
}
