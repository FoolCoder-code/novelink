import { labelNow } from '@/i18n/label'
import type { DateFormat } from '@/stores/dateFormat'
import { formatDate } from '@/utils/formatDate'

const DAY_MS = 86_400_000

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

function dayIndex(d: Date): number {
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS
}

/** Formats a last-opened timestamp relative to `now`, in the saved label language; older ones as a date. Future times count as today. */
export function formatLastOpened(ms: number, format: DateFormat, now = Date.now()): string {
  const at = new Date(Math.min(ms, now))
  const days = Math.round(dayIndex(new Date(now)) - dayIndex(at))
  if (days <= 0) return labelNow(`今天 ${pad(at.getHours())}:${pad(at.getMinutes())}`, `Today ${pad(at.getHours())}:${pad(at.getMinutes())}`)
  if (days < 7) return labelNow(`${days} 天前`, `${days} days ago`)
  if (days < 14) return labelNow('上週', 'Last week')
  return formatDate(at.getTime(), format)
}
