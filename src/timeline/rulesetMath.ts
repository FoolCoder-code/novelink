import { isGregorianLeap, type Ruleset } from '@/db/calendar'

/** Calendar parts. A missing month, day or hour counts as its first unit. */
export interface RulesetParts {
  year: number
  month?: number | null
  day?: number | null
  hour?: number | null
}

/** A complete date on a ruleset's calendar. `month` is 1-based. */
export interface RulesetDate {
  year: number
  month: number
  day: number
  hour: number
}

/** Ticks per year for each timeline scale. Leap years are averaged in. */
export interface UnitsPerYear {
  year: number
  quarter: number
  month: number
  day: number
  hour: number
}

/** The built-in Gregorian ruleset, mirroring `gregorian()` in src-tauri/src/db/calendar.rs. */
export const GREGORIAN: Ruleset = {
  id: 'gregorian',
  name: '公曆 Gregorian',
  hoursPerDay: 24,
  minutesPerHour: 60,
  months: [
    { name: '一月', days: 31 },
    { name: '二月', days: 28 },
    { name: '三月', days: 31 },
    { name: '四月', days: 30 },
    { name: '五月', days: 31 },
    { name: '六月', days: 30 },
    { name: '七月', days: 31 },
    { name: '八月', days: 31 },
    { name: '九月', days: 30 },
    { name: '十月', days: 31 },
    { name: '十一月', days: 30 },
    { name: '十二月', days: 31 },
  ],
  leap: 'gregorian',
  offsetHours: 0,
}

const ZERO_PARTS: RulesetParts = { year: 0, month: 1, day: 1, hour: 0 }

/** Days in a month, zero-based. A missing year allows the leap day. */
export function daysIn(ruleset: Ruleset, monthIndex: number, year?: number | null): number {
  const base = ruleset.months[monthIndex].days
  const leapMonth = ruleset.leap === 'gregorian' && monthIndex === 1
  return leapMonth && (year == null || isGregorianLeap(year)) ? base + 1 : base
}

/** Hours in a common year, with no leap day. */
export function yearHours(ruleset: Ruleset): number {
  return commonYearDays(ruleset) * ruleset.hoursPerDay
}

/** Hour index from 1970-01-01 00:00. Clamps a day past its month's end. */
export function indexAt(ruleset: Ruleset, parts: RulesetParts): number {
  const slot = monthSlot(ruleset, parts.month ?? 1)
  const day =
    parts.month != null && parts.day != null
      ? Math.min(parts.day, daysIn(ruleset, slot, parts.year))
      : (parts.day ?? 1)
  return epochDays(ruleset, parts.year, slot, day) * ruleset.hoursPerDay + (parts.hour ?? 0)
}

/** The complete date at an hour index from `indexAt`. */
export function dateAtIndex(ruleset: Ruleset, hours: number): RulesetDate {
  const perDay = ruleset.hoursPerDay
  const days = Math.floor(hours / perDay)
  const { year, slot, day } = civilFromEpochDays(ruleset, days)
  return { year, month: slot + 1, day, hour: hours - days * perDay }
}

/** Hours from the shared origin, Gregorian year 0 M1 D1 H0. `offsetHours` is this calendar's own year 0 on that axis. */
export function absoluteHours(ruleset: Ruleset, offsetHours: number, parts: RulesetParts): number {
  return offsetHours + indexAt(ruleset, parts) - indexAt(ruleset, ZERO_PARTS)
}

/** The inverse of `absoluteHours`. */
export function partsAtAbsolute(ruleset: Ruleset, offsetHours: number, hours: number): RulesetDate {
  return dateAtIndex(ruleset, hours - offsetHours + indexAt(ruleset, ZERO_PARTS))
}

/** Ticks per year for each scale. A quarter is a quarter of the year, as in `scale.ts`. */
export function unitsPerYear(ruleset: Ruleset): UnitsPerYear {
  const days = commonYearDays(ruleset) + (ruleset.leap === 'gregorian' ? 97 / 400 : 0)
  return { year: 1, quarter: 4, month: ruleset.months.length, day: days, hour: days * ruleset.hoursPerDay }
}

function commonYearDays(ruleset: Ruleset): number {
  return ruleset.months.reduce((sum, month) => sum + month.days, 0)
}

/** Clamps a 1-based month to the ruleset's months. */
function monthSlot(ruleset: Ruleset, month: number): number {
  return Math.min(Math.max(month - 1, 0), ruleset.months.length - 1)
}

/** Leap years in [0, year), counted by the Gregorian rule. Negative for negative years. */
function leapYearsBefore(ruleset: Ruleset, year: number): number {
  if (ruleset.leap === 'none') return 0
  const count = (y: number) => Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400)
  return count(year - 1) + 1
}

/** Days from year 0 to the first day of `year`. */
function yearStart(ruleset: Ruleset, year: number): number {
  return year * commonYearDays(ruleset) + leapYearsBefore(ruleset, year)
}

/** Days from 1970-01-01 to a day, negative before it. */
function epochDays(ruleset: Ruleset, year: number, slot: number, day: number): number {
  let beforeMonth = 0
  for (let i = 0; i < slot; i++) beforeMonth += daysIn(ruleset, i, year)
  return yearStart(ruleset, year) - yearStart(ruleset, 1970) + beforeMonth + day - 1
}

/** The inverse of `epochDays`: the year, the zero-based month and the 1-based day. */
function civilFromEpochDays(ruleset: Ruleset, days: number): { year: number; slot: number; day: number } {
  const absolute = days + yearStart(ruleset, 1970)
  const length = Math.max(commonYearDays(ruleset), 1) + (ruleset.leap === 'gregorian' ? 97 / 400 : 0)
  let year = Math.floor(absolute / length)
  while (yearStart(ruleset, year) > absolute) year--
  while (yearStart(ruleset, year + 1) <= absolute) year++
  let rest = absolute - yearStart(ruleset, year)
  const last = ruleset.months.length - 1
  for (let slot = 0; slot < last; slot++) {
    const len = daysIn(ruleset, slot, year)
    if (rest < len) return { year, slot, day: rest + 1 }
    rest -= len
  }
  return { year, slot: last, day: rest + 1 }
}
