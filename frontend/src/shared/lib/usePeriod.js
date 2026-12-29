import { useSearchParams } from 'react-router';

/** Dates in the reporting timezone (Asia/Dhaka, UTC+06), as the server counts them. */
export const dhakaToday = () => new Date(Date.now() + 6 * 3600000).toISOString().slice(0, 10);
const daysBefore = (date, days) =>
  new Date(Date.parse(date) - days * 86400000).toISOString().slice(0, 10);
const PRESETS = {
  7: () => ({ from: daysBefore(dhakaToday(), 6), to: dhakaToday() }),
  30: () => ({ from: daysBefore(dhakaToday(), 29), to: dhakaToday() }),
  month: () => ({ from: dhakaToday().slice(0, 8) + '01', to: dhakaToday() }),
};

/**
 * The report period, kept in the address (`range`, `from`, `to`) so a page can be shared or
 * reloaded. Other parameters stay as they are, except `page`, which belongs to the old period.
 * @returns {{ preset: string, range: { from: string, to: string }, choose: (preset: string, range?: { from: string, to: string }) => void }}
 */
export function usePeriod() {
  const [params, setParams] = useSearchParams();
  const preset = params.get('range') ?? '30';
  const range =
    preset === 'custom' && params.get('from') && params.get('to')
      ? { from: params.get('from'), to: params.get('to') }
      : (PRESETS[preset] ?? PRESETS['30'])();
  const choose = (value, custom = range) => {
    const next = new URLSearchParams(params);
    for (const name of ['from', 'to', 'page']) next.delete(name);
    next.set('range', value);
    if (value === 'custom') {
      next.set('from', custom.from);
      next.set('to', custom.to);
    }
    setParams(next);
  };
  return { preset, range, choose };
}
