export function cn(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ')
}

const bdt = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 })
export const fmtBDT = (n: number) => `৳${bdt.format(Math.round(n))}`
export const fmtNum = (n: number) => bdt.format(n)
export const fmtCompact = (n: number) =>
  n >= 100000 ? `${(n / 100000).toFixed(n >= 1000000 ? 1 : 2)}L` : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n)
export const fmtBDTCompact = (n: number) => `৳${fmtCompact(n)}`

export const NOW = new Date()
export const daysAgo = (d: number, h = 10, m = 0) => {
  const x = new Date(NOW)
  x.setDate(x.getDate() - d)
  x.setHours(h, m, 0, 0)
  return x.toISOString()
}
export const minsAgo = (m: number) => new Date(NOW.getTime() - m * 60000).toISOString()

export function fmtDate(iso: string, withTime = false) {
  const d = new Date(iso)
  const s = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  return withTime ? `${s}, ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : s
}
export function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}
export function timeAgo(iso: string) {
  const diff = (NOW.getTime() - new Date(iso).getTime()) / 60000
  if (diff < 1) return 'now'
  if (diff < 60) return `${Math.round(diff)}m`
  if (diff < 1440) return `${Math.round(diff / 60)}h`
  if (diff < 10080) return `${Math.round(diff / 1440)}d`
  return fmtDate(iso)
}
export const initials = (n: string) =>
  n
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
export const uid = (p = '') => p + Math.random().toString(36).slice(2, 8).toUpperCase()
