import type { EventDate, Precision } from '@/api/timeline'

const MONTHS = 12
// Calendar-agnostic: every month spans 31 days for placement, with no length check.
export const DAYS_PER_MONTH = 31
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

/** Shows the fields down to `precision`, for example `Y417-03` at month. Without a precision it shows every filled field. */
export function formatDate(date: EventDate, precision?: Precision | null): string {
  const shown = precision ? truncateTo(date, precision) : date
  const pad = (n: number) => String(n).padStart(2, '0')
  let text = `Y${shown.year}`
  if (shown.month !== null) text += `-${pad(shown.month)}`
  if (shown.day !== null) text += `-${pad(shown.day)}`
  if (shown.hour !== null) text += ` ${pad(shown.hour)}:00`
  return text
}

/** Whether `year` is a Gregorian leap year. Negative years follow the same rule. */
export function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
}

/** Length of a Gregorian month. Used to clamp dates, not to place them. */
export function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28
  return [4, 6, 9, 11].includes(month) ? 30 : 31
}

/** Lowers a day that the month does not have to its last day. Dates without a month or day pass through. */
export function clampDay(date: EventDate): EventDate {
  if (date.month === null || date.day === null) return date
  return { ...date, day: Math.min(date.day, daysInMonth(date.year, date.month)) }
}

/** Drops the fields finer than `precision`, so a date shows only the units its view resolves. */
export function truncateTo(date: EventDate, precision: Precision): EventDate {
  const depth = PRECISION_ORDER.indexOf(precision)
  return {
    year: date.year,
    month: depth >= 1 ? date.month : null,
    day: depth >= 2 ? date.day : null,
    hour: depth >= 3 ? date.hour : null,
  }
}
