/**
 * Formats a decimal string amount (as the API returns it) in a currency. BDT uses the ৳ sign
 * and Indian digit grouping; other currencies use the browser's currency format.
 * @param {string | number} amount
 * @param {string} [currency]
 */
export function formatMoney(amount, currency = 'BDT') {
  const value = Number(amount);
  if (currency === 'BDT') {
    // Sign before the symbol: −৳2,670, not ৳-2,670 (profit can be negative).
    const sign = value < 0 ? '-' : '';
    return `${sign}৳${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(Math.abs(value))}`;
  }
  return new Intl.NumberFormat('en', { style: 'currency', currency }).format(value);
}
