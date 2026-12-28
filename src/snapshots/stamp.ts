import type { DateFormat } from '@/stores/dateFormat'
import { formatClock } from '@/utils/formatClock'
import { formatDate } from '@/utils/formatDate'

const pad = (n: number) => String(n).padStart(2, '0')

/** How each snapshot and backup is named everywhere: `2026/12/23 00:12` in the date format, with the seconds where two share a minute. */
export function stampsOf(items: readonly { id: string; createdAt: number }[], format: DateFormat): Map<string, string> {
  const stampOf = (ms: number) => `${formatDate(ms, format)} ${formatClock(ms)}`
  const times = new Map<string, number>()
  for (const { createdAt } of items) times.set(stampOf(createdAt), (times.get(stampOf(createdAt)) ?? 0) + 1)
  return new Map(
    items.map(({ id, createdAt }) => {
      const stamp = stampOf(createdAt)
      return [id, times.get(stamp)! > 1 ? `${stamp}:${pad(new Date(createdAt).getSeconds())}` : stamp]
    }),
  )
}
