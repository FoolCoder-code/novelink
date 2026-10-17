import type { EventDate, Precision } from '@/api/timeline'

const MONTHS = 12
// Calendar-agnostic: every month spans 31 days for placement, with no length check.
const DAYS_PER_MONTH = 31
const PRECISION_ORDER: Precision[] = ['year', 'month', 'day', 'hour']

/** Position on a continuous year axis. Month and day are placed uniformly, so the axis stays calendar-agnostic. */
export function ordinal(date: EventDate): number {
  const days = ((date.month ?? 1) - 1) * DAYS_PER_MONTH + ((date.day ?? 1) - 1) + (date.hour ?? 0) / 24
  return date.year + days / (MONTHS * DAYS_PER_MONTH)
}

/** Orders dates by year, month, day and hour. Missing fields count as the first unit. */
export function compareDates(a: EventDate, b: EventDate): number {
  return (
    a.year - b.year ||
    (a.month ?? 1) - (b.month ?? 1) ||
    (a.day ?? 1) - (b.day ?? 1) ||
    (a.hour ?? 0) - (b.hour ?? 0)
  )
}

/** The coarsest precision that a date's filled fields can express. */
export function finestPrecision(date: EventDate): Precision {
  if (date.hour !== null) return 'hour'
  if (date.day !== null) return 'day'
  if (date.month !== null) return 'month'
  return 'year'
}

/** Whether `precision` is at most as fine as the date's fields. */
export function precisionFits(precision: Precision, date: EventDate): boolean {
  return PRECISION_ORDER.indexOf(precision) <= PRECISION_ORDER.indexOf(finestPrecision(date))
}

/** Displays only the filled fields, for example `Y417`, `Y417-03` or `Y417-03-14 23:00`. */
export function formatDate(date: EventDate): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  let text = `Y${date.year}`
  if (date.month !== null) text += `-${pad(date.month)}`
  if (date.day !== null) text += `-${pad(date.day)}`
  if (date.hour !== null) text += ` ${pad(date.hour)}:00`
  return text
}
