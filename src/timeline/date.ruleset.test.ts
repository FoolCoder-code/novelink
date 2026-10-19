import { describe, expect, it } from 'vitest'
import type { EventDate } from '@/api/timeline'
import { isGregorianLeap } from '@/db/calendar'
import { civilFromDays, dateAtIndex, daysFromCivil, daysInMonth, indexAt, isLeapYear } from './date'
import { GREGORIAN, daysIn, dateAtIndex as rulesetDateAtIndex, indexAt as rulesetIndexAt } from './rulesetMath'

const YEARS = [-400, -101, -100, -4, -1, 0, 1, 4, 1600, 1700, 1900, 2000, 2024, 2100, 2400]
const DAYS = [1, 28, 29, 30, 31]
const HOURS = [0, 23]

const dates: EventDate[] = YEARS.flatMap((year) =>
  Array.from({ length: 12 }, (_, m) => m + 1).flatMap((month) =>
    DAYS.flatMap((day) => HOURS.map((hour) => ({ year, month, day, hour }))),
  ),
)

describe('date.ts matches rulesetMath for the Gregorian ruleset', () => {
  it.each(dates.map((date) => [date] as const))('indexAt agrees for %j', (date) => {
    expect(indexAt(date, 'hour')).toBe(rulesetIndexAt(GREGORIAN, date))
    expect(indexAt(date, 'day')).toBe(rulesetIndexAt(GREGORIAN, { ...date, hour: 0 }) / 24)
  })

  it.each(dates.map((date) => [date] as const))('dateAtIndex agrees for %j', (date) => {
    const hours = rulesetIndexAt(GREGORIAN, date)
    expect(dateAtIndex(hours, 'hour')).toEqual(rulesetDateAtIndex(GREGORIAN, hours))
    const days = Math.floor(hours / 24)
    expect(dateAtIndex(days, 'day')).toEqual(rulesetDateAtIndex(GREGORIAN, days * 24))
  })

  it.each(YEARS.map((year) => [year] as const))('calendar helpers agree for year %i', (year) => {
    expect(isLeapYear(year)).toBe(isGregorianLeap(year))
    for (let month = 1; month <= 12; month++) {
      expect(daysInMonth(year, month)).toBe(daysIn(GREGORIAN, month - 1, year))
    }
    const days = daysFromCivil(year, 3, 1)
    expect(days * 24).toBe(rulesetIndexAt(GREGORIAN, { year, month: 3, day: 1, hour: 0 }))
    const { year: y, month, day } = rulesetDateAtIndex(GREGORIAN, days * 24)
    expect(civilFromDays(days)).toEqual({ year: y, month, day })
  })
})
