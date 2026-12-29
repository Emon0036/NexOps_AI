const bdtNumber = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

/** Formats an amount in Bangladeshi Taka, e.g. ৳1,23,450. */
export const formatBDT = (amount) => `৳${bdtNumber.format(Math.round(amount))}`;

export const formatNumber = (value) => bdtNumber.format(value);

/** Compact South-Asian notation: 1.2K, 3.45L (lakh). */
export function formatCompact(value) {
  if (value >= 100000) return `${(value / 100000).toFixed(value >= 1000000 ? 1 : 2)}L`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}K`;
  return String(Math.round(value));
}

export const formatBDTCompact = (amount) => `৳${formatCompact(amount)}`;

export function formatDate(iso, withTime = false) {
  const date = new Date(iso);
  const day = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  if (!withTime) return day;
  return `${day}, ${date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
}

/** A date that may be years ago, e.g. 5 Mar 2026. */
export const formatDay = (iso) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function formatTime(iso) {
  return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

/** Short relative age such as "5m", "3h", "2d"; older dates fall back to a date. */
export function timeAgo(iso, now = Date.now()) {
  const minutes = (now - new Date(iso).getTime()) / 60000;
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${Math.round(minutes)}m`;
  if (minutes < 1440) return `${Math.round(minutes / 60)}h`;
  if (minutes < 10080) return `${Math.round(minutes / 1440)}d`;
  return formatDate(iso);
}

export function initials(name) {
  return name
    .split(' ')
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

export const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);
