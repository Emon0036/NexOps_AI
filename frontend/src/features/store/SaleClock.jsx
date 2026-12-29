import { useEffect, useState } from 'react';

const WEEK = 7 * 86_400_000;
const pad = (n) => String(n).padStart(2, '0');

/**
 * Time left on a real promotion, counted from the server's clock. Shown in the last week only;
 * the exact end date is always written next to the offer, so this is decoration for readers.
 */
export function SaleClock({ endsAt, serverTime }) {
  const [offset] = useState(() => Date.parse(serverTime) - Date.now());
  const [left, setLeft] = useState(() => Date.parse(endsAt) - Date.parse(serverTime));
  useEffect(() => {
    const id = window.setInterval(() => setLeft(Date.parse(endsAt) - (Date.now() + offset)), 1000);
    return () => window.clearInterval(id);
  }, [endsAt, offset]);
  if (!(left > 0) || left > WEEK) return null;
  const s = Math.floor(left / 1000);
  const parts = [
    ['Days', Math.floor(s / 86_400)],
    ['Hours', Math.floor(s / 3600) % 24],
    ['Mins', Math.floor(s / 60) % 60],
    ['Secs', s % 60],
  ];
  return (
    <div className="n-clock" aria-hidden="true" data-testid="sale-clock">
      {parts.slice(parts[0][1] ? 0 : 1, parts[0][1] ? 3 : 4).map(([name, value]) => (
        <div key={name}>
          <b>{pad(value)}</b>
          <span>{name}</span>
        </div>
      ))}
    </div>
  );
}
