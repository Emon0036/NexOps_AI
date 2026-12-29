import { useId } from 'react';
import { cn } from '../lib/cn.js';

/** NexOps logo from the design. `markOnly` hides the wordmark (collapsed sidebar). */
export function NexLogo({ markOnly = false, className }) {
  return (
    <span className={cn('flex items-center gap-2.5', className)}>
      <svg viewBox="0 0 32 32" className="size-8 shrink-0 -rotate-3" aria-hidden="true">
        <path
          d="M9 0h14a9 9 0 0 1 9 9v14a9 9 0 0 1-9 9H3.5A3.5 3.5 0 0 1 0 28.5V9a9 9 0 0 1 9-9z"
          fill="var(--c-primary-fill)"
        />
        <path
          d="M9 22V10l14 12V10"
          stroke="#fff"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        <circle cx="23" cy="10" r="2.2" fill="#f6c177" />
      </svg>
      {markOnly ? (
        <span className="sr-only">NexOps AI</span>
      ) : (
        <span className="font-head text-[19px] font-bold">
          NexOps <em className="font-accent text-primary">AI</em>
        </span>
      )}
    </span>
  );
}

export function MessengerMark({ className = 'size-4' }) {
  const gradientId = useId();
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#0866FF" />
          <stop offset="1" stopColor="#A033FF" />
        </linearGradient>
      </defs>
      <path
        d="M12 2C6.4 2 2 6.1 2 11.7c0 2.9 1.2 5.5 3.2 7.2v3.1l3-1.6c1.2.3 2.4.5 3.8.5 5.6 0 10-4.1 10-9.7S17.6 2 12 2z"
        fill={`url(#${gradientId})`}
      />
      <path d="M6.5 14.5l3-4.7 2.4 1.8 3-1.8-3 4.7-2.4-1.8-3 1.8z" fill="#fff" />
    </svg>
  );
}

export function InstagramMark({ className = 'size-4' }) {
  const gradientId = useId();
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#FEB43A" />
          <stop offset=".5" stopColor="#E1306C" />
          <stop offset="1" stopColor="#833AB4" />
        </linearGradient>
      </defs>
      <rect width="24" height="24" rx="6.5" fill={`url(#${gradientId})`} />
      <rect
        x="6"
        y="6"
        width="12"
        height="12"
        rx="3.6"
        stroke="#fff"
        strokeWidth="1.7"
        fill="none"
      />
      <circle cx="12" cy="12" r="2.8" stroke="#fff" strokeWidth="1.7" fill="none" />
      <circle cx="16.1" cy="7.9" r=".9" fill="#fff" />
    </svg>
  );
}

/** Lettermark tile for providers without an icon in the design. */
export function ProviderTile({ label, color, className }) {
  return (
    <span
      className={cn(
        'grid size-10 shrink-0 place-items-center rounded-[10px] text-[12px] font-bold text-white',
        className,
      )}
      style={{ background: color }}
      aria-hidden="true"
    >
      {label}
    </span>
  );
}
