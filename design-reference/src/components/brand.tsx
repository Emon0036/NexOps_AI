import { cn } from '../lib/utils'

export function NexLogo({ className, mark = false }: { className?: string; mark?: boolean }) {
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-hidden>
        <rect width="32" height="32" rx="8" fill="var(--c-primary)" />
        <path d="M9 22V10l14 12V10" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        <circle cx="23" cy="10" r="2.2" fill="#fff" opacity=".55" />
      </svg>
      {!mark && (
        <span className="text-[15px] font-semibold tracking-tight">
          NexOps <span className="text-primary">AI</span>
        </span>
      )}
    </div>
  )
}

export function FacebookMark({ className = 'size-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <circle cx="12" cy="12" r="12" fill="#1877F2" />
      <path d="M13.4 19v-6.2h2.1l.3-2.4h-2.4V8.9c0-.7.2-1.2 1.2-1.2h1.3V5.6c-.2 0-1-.1-1.9-.1-1.9 0-3.2 1.2-3.2 3.3v1.7H8.7v2.4h2.1V19h2.6z" fill="#fff" />
    </svg>
  )
}
export function MessengerMark({ className = 'size-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <defs>
        <linearGradient id="msg" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#0866FF" />
          <stop offset="1" stopColor="#A033FF" />
        </linearGradient>
      </defs>
      <path d="M12 2C6.4 2 2 6.1 2 11.7c0 2.9 1.2 5.5 3.2 7.2v3.1l3-1.6c1.2.3 2.4.5 3.8.5 5.6 0 10-4.1 10-9.7S17.6 2 12 2z" fill="url(#msg)" />
      <path d="M6.5 14.5l3-4.7 2.4 1.8 3-1.8-3 4.7-2.4-1.8-3 1.8z" fill="#fff" />
    </svg>
  )
}
export function InstagramMark({ className = 'size-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <defs>
        <linearGradient id="ig" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#FEB43A" />
          <stop offset=".5" stopColor="#E1306C" />
          <stop offset="1" stopColor="#833AB4" />
        </linearGradient>
      </defs>
      <rect width="24" height="24" rx="6.5" fill="url(#ig)" />
      <rect x="6" y="6" width="12" height="12" rx="3.6" stroke="#fff" strokeWidth="1.7" fill="none" />
      <circle cx="12" cy="12" r="2.8" stroke="#fff" strokeWidth="1.7" fill="none" />
      <circle cx="16.1" cy="7.9" r=".9" fill="#fff" />
    </svg>
  )
}

/** Generic provider lettermark tile for integrations without a public icon. */
export function ProviderTile({ label, color, className }: { label: string; color: string; className?: string }) {
  return (
    <div
      className={cn('grid size-10 shrink-0 place-items-center rounded-[10px] text-[13px] font-bold text-white', className)}
      style={{ background: color }}
      aria-hidden
    >
      {label}
    </div>
  )
}

export type Channel = 'messenger' | 'instagram' | 'website' | 'woocommerce' | 'manual'
export function ChannelIcon({ channel, className = 'size-4' }: { channel: Channel; className?: string }) {
  if (channel === 'messenger') return <MessengerMark className={className} />
  if (channel === 'instagram') return <InstagramMark className={className} />
  if (channel === 'woocommerce')
    return (
      <span className={cn('grid place-items-center rounded-full bg-[#7F54B3] text-[8px] font-bold text-white', className)}>W</span>
    )
  if (channel === 'manual')
    return (
      <span className={cn('grid place-items-center rounded-full bg-surface-3 text-[8px] font-bold text-muted', className)}>M</span>
    )
  return <span className={cn('grid place-items-center rounded-full bg-primary text-[8px] font-bold text-white', className)}>N</span>
}
export const channelLabel: Record<Channel, string> = {
  messenger: 'Messenger',
  instagram: 'Instagram',
  website: 'NexOps Store',
  woocommerce: 'WooCommerce',
  manual: 'Manual',
}
