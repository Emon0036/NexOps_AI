import { useRef } from 'react';
import { cn } from '../lib/cn.js';

/** Moves focus and selection between tabs with the arrow, Home and End keys. */
function useRovingKeys(options, value, onChange) {
  const listRef = useRef(null);
  function onKeyDown(event) {
    const index = options.findIndex((option) => option.value === value);
    const last = options.length - 1;
    const next = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    onChange(options[next].value);
    listRef.current?.querySelectorAll('[role="tab"]')[next]?.focus();
  }
  return { listRef, onKeyDown };
}

/**
 * Pill tabs, as in the store. Each option: { value, label, count? }.
 * Tabs filter the content below them, so `controls` should name that region's id.
 */
export function Tabs({ value, onChange, options, label, controls, className }) {
  const { listRef, onKeyDown } = useRovingKeys(options, value, onChange);
  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn('no-bar flex gap-2 overflow-x-auto py-1 md:flex-wrap', className)}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={controls}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.value)}
            className={cn(
              'flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-full border-[1.5px] px-4 text-[13.5px] font-bold whitespace-nowrap transition-colors',
              selected
                ? 'border-edge-ink bg-tab text-tab-fg'
                : 'border-line-strong bg-surface text-fg hover:border-fg hover:bg-primary-subtle hover:text-primary',
            )}
          >
            {option.label}
            {option.count !== undefined && (
              <span
                className={cn(
                  'tabular rounded-full px-1.5 text-[11px]',
                  selected ? 'bg-surface text-fg' : 'bg-surface-2 text-muted',
                )}
              >
                {option.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Compact pill-style segmented control, same keyboard model as Tabs. */
export function Segmented({ value, onChange, options, label, size = 'md', className }) {
  const { listRef, onKeyDown } = useRovingKeys(options, value, onChange);
  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn(
        'inline-flex rounded-full border-[1.5px] border-line-strong bg-surface-2 p-0.5',
        className,
      )}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.value)}
            className={cn(
              'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full font-bold whitespace-nowrap transition-colors [&_svg]:size-3.5',
              size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-8 px-3 text-[13px]',
              selected ? 'bg-primary text-primary-fg shadow-hard-soft' : 'text-muted hover:text-fg',
            )}
          >
            {option.label}
            {option.count !== undefined && (
              <span className={cn('tabular text-[11px]', !selected && 'text-muted')}>
                {option.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
