import { Banknote, PackageCheck, RefreshCw, Truck } from 'lucide-react';
import { formatMoney } from '../../shared/lib/money.js';

/** Older store payloads have no payment block; cash on delivery was always on. */
export const takesCash = (store) => store.payment?.cod?.enabled !== false;

/**
 * Service facts for the hero, footer and product page. Each one is read from the store's own
 * settings; a store that has not set something up simply shows fewer.
 */
export function storeFacts(store) {
  const { options = [], freeDeliveryMin } = store.delivery ?? {};
  const facts = [];
  if (freeDeliveryMin)
    facts.push({
      id: 'free',
      icon: Truck,
      title: 'Free delivery',
      body: `On orders over ${formatMoney(freeDeliveryMin, store.currency)}`,
    });
  if (options[0])
    facts.push({
      id: 'delivery',
      icon: PackageCheck,
      title: options[0].label,
      body: [formatMoney(options[0].fee, store.currency), options[0].eta]
        .filter(Boolean)
        .join(', '),
    });
  if (takesCash(store))
    facts.push({
      id: 'cod',
      icon: Banknote,
      title: 'Cash on delivery',
      body: 'Pay when your order arrives',
    });
  if (store.policies?.returns)
    facts.push({
      id: 'returns',
      icon: RefreshCw,
      title: 'Returns',
      body: 'Read how they work before you buy',
    });
  return facts;
}
