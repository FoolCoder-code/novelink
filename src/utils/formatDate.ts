import type { DateFormat } from '@/stores/dateFormat'

const pad = (n: number) => String(n).padStart(2, '0')

/** The local calendar date of an epoch-millisecond time, in one of the offered date formats. */
export function formatDate(ms: number, format: DateFormat): string {
  const date = new Date(ms)
  return format
    .replace('yyyy', String(date.getFullYear()))
    .replace('MM', pad(date.getMonth() + 1))
    .replace('dd', pad(date.getDate()))
}
