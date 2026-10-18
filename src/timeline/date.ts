import type { EventDate, Precision } from '@/api/timeline'

const MONTHS = 12
const PRECISION_ORDER: Precision[] = ['year', 'month', 'day', 'hour']
const EPSILON = 1e-9
const HOUR_EPSILON = 1e-6

/** Position on a continuous year axis. Each year is its Gregorian length, so 1 January of year N+1 sits at N + 1. */
export function ordinal(date: EventDate): number {
  const yearStart = indexAt({ year: date.year, month: 1, day: 1, hour: 0 }, 'hour')
  return date.year + (indexAt(date, 'hour') - yearStart) / (24 * yearLength(date.year))
}

/** Index of the unit at `position`, the inverse of `ordinal` at that precision. */
export function unitAt(position: number, precision: Precision): number {
  const year = Math.floor(position + EPSILON)
  const yearStart = indexAt({ year, month: 1, day: 1, hour: 0 }, 'hour')
  const hours = Math.floor((position - year) * 24 * yearLength(year) + HOUR_EPSILON)
  return indexAt(dateAtIndex(yearStart + hours, 'hour'), precision)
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

/** Days in a Gregorian year. */
export function yearLength(year: number): number {
  return isLeapYear(year) ? 366 : 365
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

/** The finer of two precisions. */
export function finerPrecision(a: Precision, b: Precision): Precision {
  return PRECISION_ORDER.indexOf(a) >= PRECISION_ORDER.indexOf(b) ? a : b
}

/** Days from 1970-01-01 to a proleptic Gregorian date. Negative before that day, so every year works. */
export function daysFromCivil(year: number, month: number, day: number): number {
  const shifted = month <= 2 ? year - 1 : year
  const era = Math.floor(shifted / 400)
  const yearOfEra = shifted - era * 400
  const monthFromMarch = (month + 9) % 12
  const dayOfYear = Math.floor((153 * monthFromMarch + 2) / 5) + day - 1
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear
  return era * 146097 + dayOfEra - 719468
}

/** The inverse of `daysFromCivil`. */
export function civilFromDays(days: number): { year: number; month: number; day: number } {
  const shifted = days + 719468
  const era = Math.floor(shifted / 146097)
  const dayOfEra = shifted - era * 146097
  const yearOfEra = Math.floor((dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36524) - Math.floor(dayOfEra / 146096)) / 365)
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100))
  const monthFromMarch = Math.floor((5 * dayOfYear + 2) / 153)
  const day = dayOfYear - Math.floor((153 * monthFromMarch + 2) / 5) + 1
  const month = monthFromMarch < 10 ? monthFromMarch + 3 : monthFromMarch - 9
  return { year: yearOfEra + era * 400 + (month <= 2 ? 1 : 0), month, day }
}

/**
 * Position of a date counted in `precision` units from year 0, on the Gregorian calendar. Missing fields count as the
 * first unit, and a day that the month lacks is clamped first.
 */
export function indexAt(date: EventDate, precision: Precision): number {
  const clamped = clampDay(date)
  const month = clamped.month ?? 1
  if (precision === 'year') return clamped.year
  if (precision === 'month') return clamped.year * MONTHS + month - 1
  const days = daysFromCivil(clamped.year, month, clamped.day ?? 1)
  return precision === 'day' ? days : days * 24 + (clamped.hour ?? 0)
}

/** The complete date at a position from `indexAt`. Fields finer than `precision` take their first value. */
export function dateAtIndex(index: number, precision: Precision): EventDate {
  if (precision === 'year') return { year: index, month: 1, day: 1, hour: 0 }
  if (precision === 'month') {
    const year = Math.floor(index / MONTHS)
    return { year, month: index - year * MONTHS + 1, day: 1, hour: 0 }
  }
  const days = precision === 'hour' ? Math.floor(index / 24) : index
  const { year, month, day } = civilFromDays(days)
  return { year, month, day, hour: precision === 'hour' ? index - days * 24 : 0 }
}
