import type { EventDate, Precision } from '@/api/timeline'
import { isGregorianLeap, type Ruleset } from '@/db/calendar'
import { GREGORIAN, dateAtIndex as rulesetDateAtIndex, daysIn, indexAt as rulesetIndexAt } from './rulesetMath'

const PRECISION_ORDER: Precision[] = ['year', 'month', 'day', 'hour']
const EPSILON = 1e-9
const HOUR_EPSILON = 1e-6

/**
 * Position on a continuous year axis. Each year is its own length on `ruleset`, so 1 January of year N+1 sits at N + 1.
 * The Gregorian default is the only one with a leap rule.
 */
export function ordinal(date: EventDate, ruleset: Ruleset = GREGORIAN): number {
  const yearStart = rulesetIndexAt(ruleset, { year: date.year, month: 1, day: 1, hour: 0 })
  return date.year + (rulesetIndexAt(ruleset, date) - yearStart) / (ruleset.hoursPerDay * yearLength(date.year, ruleset))
}

/** The hour that `position` falls in on `ruleset`, the inverse of `ordinal`. */
export function dateAtPosition(position: number, ruleset: Ruleset = GREGORIAN): EventDate {
  const year = Math.floor(position + EPSILON)
  const yearStart = rulesetIndexAt(ruleset, { year, month: 1, day: 1, hour: 0 })
  const hours = Math.floor((position - year) * ruleset.hoursPerDay * yearLength(year, ruleset) + HOUR_EPSILON)
  return rulesetDateAtIndex(ruleset, yearStart + hours)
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
export const isLeapYear = isGregorianLeap

/** Days in a year of `ruleset`, summed over its months. The leap rule applies only where the ruleset has one. */
export function yearLength(year: number, ruleset: Ruleset = GREGORIAN): number {
  return ruleset.months.reduce((days, _, month) => days + daysIn(ruleset, month, year), 0)
}

/** Length of a Gregorian month. Used to clamp dates, not to place them. */
export function daysInMonth(year: number, month: number): number {
  return daysIn(GREGORIAN, month - 1, year)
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

/** The unit an end counts in: the event's precision, but no finer than the end's own fields. */
export function endPrecision(end: EventDate, precision: Precision | null): Precision {
  const own = finestPrecision(end)
  return precision && PRECISION_ORDER.indexOf(precision) <= PRECISION_ORDER.indexOf(own) ? precision : own
}

/**
 * Where a range stops on the axis. A stored end is the last unit the range includes: a year, month or day end
 * covers that whole unit, so the range stops where the next one starts. An hour end is an instant.
 */
export function endEdge(end: EventDate, precision: Precision | null, ruleset: Ruleset = GREGORIAN): EventDate {
  const unit = endPrecision(end, precision)
  return unit === 'hour' ? end : dateAtIndex(indexAt(end, unit, ruleset) + 1, unit, ruleset)
}

/** The stored end of a range that stops at `edge`: the last whole unit of `precision` before it. An hour edge is itself. */
export function lastIncluded(edge: EventDate, precision: Precision, ruleset: Ruleset = GREGORIAN): EventDate {
  return precision === 'hour' ? edge : dateAtIndex(indexAt(edge, precision, ruleset) - 1, precision, ruleset)
}

/** Days from 1970-01-01 to a proleptic Gregorian date. Negative before that day, so every year works. */
export function daysFromCivil(year: number, month: number, day: number): number {
  return rulesetIndexAt(GREGORIAN, { year, month, day, hour: 0 }) / GREGORIAN.hoursPerDay
}

/** The inverse of `daysFromCivil`. */
export function civilFromDays(days: number): { year: number; month: number; day: number } {
  const { year, month, day } = rulesetDateAtIndex(GREGORIAN, days * GREGORIAN.hoursPerDay)
  return { year, month, day }
}

/**
 * Position of a date counted in `precision` units from year 0 of `ruleset`. Missing fields count as the first unit, and a
 * day that the month lacks is clamped first.
 */
export function indexAt(date: EventDate, precision: Precision, ruleset: Ruleset = GREGORIAN): number {
  if (precision === 'year') return date.year
  if (precision === 'month') return date.year * ruleset.months.length + (date.month ?? 1) - 1
  const hours = rulesetIndexAt(ruleset, precision === 'hour' ? date : { ...date, hour: 0 })
  return precision === 'day' ? hours / ruleset.hoursPerDay : hours
}

/** The complete date at a position from `indexAt`. Fields finer than `precision` take their first value. */
export function dateAtIndex(index: number, precision: Precision, ruleset: Ruleset = GREGORIAN): EventDate {
  if (precision === 'year') return { year: index, month: 1, day: 1, hour: 0 }
  if (precision === 'month') {
    const months = ruleset.months.length
    const year = Math.floor(index / months)
    return { year, month: index - year * months + 1, day: 1, hour: 0 }
  }
  return rulesetDateAtIndex(ruleset, precision === 'hour' ? index : index * ruleset.hoursPerDay)
}
