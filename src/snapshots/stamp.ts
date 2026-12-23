import { formatClock } from '@/utils/formatClock'

const pad = (n: number) => String(n).padStart(2, '0')

function stampOf(ms: number): string {
  const date = new Date(ms)
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${formatClock(ms)}`
}

/** How each snapshot is named everywhere: `12-23 00:12`, with the seconds where two share a minute. */
export function stampsOf(items: readonly { id: string; createdAt: number }[]): Map<string, string> {
  const times = new Map<string, number>()
  for (const { createdAt } of items) times.set(stampOf(createdAt), (times.get(stampOf(createdAt)) ?? 0) + 1)
  return new Map(
    items.map(({ id, createdAt }) => {
      const stamp = stampOf(createdAt)
      return [id, times.get(stamp)! > 1 ? `${stamp}:${pad(new Date(createdAt).getSeconds())}` : stamp]
    }),
  )
}
