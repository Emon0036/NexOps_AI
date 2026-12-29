import { dhakaToday } from '../lib/usePeriod.js';
import { Input } from './form.jsx';
import { Tabs } from './Tabs.jsx';

const PRESET_TABS = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: 'month', label: 'This month' },
  { value: 'custom', label: 'Custom' },
];

/** Period tabs and custom dates for a report. `period` comes from usePeriod(). */
export function PeriodPicker({ period: { preset, range, choose } }) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <Tabs
        value={preset}
        onChange={(value) => choose(value)}
        options={PRESET_TABS}
        label="Report period"
      />
      {preset === 'custom' && (
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <Input
            type="date"
            aria-label="From"
            className="w-40"
            value={range.from}
            max={range.to}
            onChange={(e) => e.target.value && choose('custom', { ...range, from: e.target.value })}
          />
          <span className="text-muted">to</span>
          <Input
            type="date"
            aria-label="To"
            className="w-40"
            value={range.to}
            min={range.from}
            max={dhakaToday()}
            onChange={(e) => e.target.value && choose('custom', { ...range, to: e.target.value })}
          />
        </div>
      )}
      <span className="text-xs text-muted">
        {range.from} – {range.to} · Asia/Dhaka
      </span>
    </div>
  );
}
