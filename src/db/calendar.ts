// Mirrors src-tauri/src/db/calendar.rs. Both sides read src/db/calendar-vectors.json. The backend stays the authority.

export type LeapRule = 'none' | 'gregorian'

export interface Month {
  name: string
  days: number
}

export interface Ruleset {
  id: string
  name: string
  hoursPerDay: number
  minutesPerHour: number
  months: Month[]
  leap: LeapRule
  /** Hours from the Gregorian origin to this calendar's year 0. The built-in one is 0. */
  offsetHours: number
}

/** Missing parts are left out or null. Every part is optional. */
export interface DateTimeParts {
  year?: number | null
  month?: number | null
  day?: number | null
  hour?: number | null
  minute?: number | null
}

export type ViolationPart = 'month' | 'day' | 'hour' | 'minute'
export type ViolationCode = 'out_of_range' | 'needs_month' | 'needs_hour'

export interface Violation {
  part: ViolationPart
  code: ViolationCode
}

export function isGregorianLeap(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
}

function monthIndex(ruleset: Ruleset, month: number): number | null {
  const index = month - 1
  return Number.isInteger(index) && index >= 0 && index < ruleset.months.length ? index : null
}

function daysIn(ruleset: Ruleset, index: number, year: number | null | undefined): number {
  const base = ruleset.months[index].days
  const leapMonth = ruleset.leap === 'gregorian' && index === 1
  const leap = year == null || isGregorianLeap(year)
  return leapMonth && leap ? base + 1 : base
}

/** Checks each present part in order: month, day, hour, minute. The year is never out of range. */
export function validateDatetime(ruleset: Ruleset, parts: DateTimeParts): Violation[] {
  const out: Violation[] = []
  const { year, month, day, hour, minute } = parts
  const index = month == null ? null : monthIndex(ruleset, month)
  if (month != null && index === null) out.push({ part: 'month', code: 'out_of_range' })
  if (day != null) {
    if (month == null) out.push({ part: 'day', code: 'needs_month' })
    else if (index !== null && (day < 1 || day > daysIn(ruleset, index, year)))
      out.push({ part: 'day', code: 'out_of_range' })
  }
  if (hour != null && (hour < 0 || hour >= ruleset.hoursPerDay))
    out.push({ part: 'hour', code: 'out_of_range' })
  if (minute != null) {
    if (hour == null) out.push({ part: 'minute', code: 'needs_hour' })
    if (minute < 0 || minute >= ruleset.minutesPerHour) out.push({ part: 'minute', code: 'out_of_range' })
  }
  return out
}
