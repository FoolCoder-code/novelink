import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Ruleset } from '@/db/calendar'
import {
  absoluteHours,
  dateAtIndex,
  daysIn,
  indexAt,
  partsAtAbsolute,
  unitsPerYear,
  yearHours,
  type RulesetParts,
} from './rulesetMath'

interface Vector {
  ruleset: Ruleset
  offsetHours: number
  parts: RulesetParts
  absoluteHours: number
}

const vectors: Vector[] = JSON.parse(readFileSync(join(process.cwd(), 'shared/calendar-math-vectors.json'), 'utf8'))

const GREGORIAN: Ruleset = {
  id: 'gregorian',
  name: '公曆 Gregorian',
  hoursPerDay: 24,
  minutesPerHour: 60,
  months: [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31].map((days, i) => ({ name: `${i + 1}月`, days })),
  leap: 'gregorian',
  offsetHours: 0,
}
const LUNAR: Ruleset = {
  id: 'lunar13',
  name: '測試十三月',
  hoursPerDay: 20,
  minutesPerHour: 60,
  months: [25, 24, 26, 25, 24, 26, 25, 24, 26, 25, 24, 26, 20].map((days, i) => ({ name: `第${i + 1}月`, days })),
  leap: 'none',
  offsetHours: 0,
}

/** Hours from the Unix epoch on the real Gregorian calendar, used as an independent oracle. */
function gregorianOracle(hours: number) {
  const date = new Date(hours * 3600000)
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: date.getUTCHours(),
  }
}

/** A spread of hours from about -3400 to +3400 years, plus the first few hours of year 0 and 1970. */
const SAMPLE_HOURS = Array.from({ length: 601 }, (_, k) => (k - 300) * 100003)

describe('vectors', () => {
  it.each(vectors.map((v, i) => [i, v] as const))('case %i matches the oracle', (_, v) => {
    expect(absoluteHours(v.ruleset, v.offsetHours, v.parts)).toBe(v.absoluteHours)
  })

  it.each(vectors.map((v, i) => [i, v] as const))('case %i round trips through partsAtAbsolute', (_, v) => {
    const parts = partsAtAbsolute(v.ruleset, v.offsetHours, v.absoluteHours)
    expect(absoluteHours(v.ruleset, v.offsetHours, parts)).toBe(v.absoluteHours)
  })
})

describe('Gregorian ruleset', () => {
  it('counts leap days in leap years, including negative ones', () => {
    expect(daysIn(GREGORIAN, 1, 2000)).toBe(29)
    expect(daysIn(GREGORIAN, 1, 1900)).toBe(28)
    expect(daysIn(GREGORIAN, 1, -4)).toBe(29)
    expect(daysIn(GREGORIAN, 1, -100)).toBe(28)
    expect(daysIn(GREGORIAN, 1)).toBe(29)
    expect(daysIn(GREGORIAN, 0, 2000)).toBe(31)
  })

  it('measures the absolute axis from Gregorian year 0', () => {
    expect(absoluteHours(GREGORIAN, 0, { year: 0, month: 1, day: 1, hour: 0 })).toBe(0)
    expect(absoluteHours(GREGORIAN, 0, { year: 1970, month: 1, day: 1, hour: 0 })).toBe(17268672)
  })

  it('has 8760 hours in a common year', () => {
    expect(yearHours(GREGORIAN)).toBe(8760)
  })

  it('matches the real calendar for every sampled hour', () => {
    for (const hours of SAMPLE_HOURS) {
      const date = dateAtIndex(GREGORIAN, hours)
      expect({ year: date.year, month: date.month, day: date.day, hour: date.hour }).toEqual(gregorianOracle(hours))
      expect(indexAt(GREGORIAN, date)).toBe(hours)
    }
  })

  it('places the Feb 29 of a leap year and the Mar 1 after it one day apart', () => {
    const feb29 = indexAt(GREGORIAN, { year: 2000, month: 2, day: 29, hour: 0 })
    expect(indexAt(GREGORIAN, { year: 2000, month: 3, day: 1, hour: 0 })).toBe(feb29 + 24)
    expect(indexAt(GREGORIAN, { year: 1900, month: 3, day: 1, hour: 0 })).toBe(
      indexAt(GREGORIAN, { year: 1900, month: 2, day: 28, hour: 0 }) + 24,
    )
  })
})

describe('13-month ruleset with 20-hour days', () => {
  it('has 320 days and 6400 hours in a common year', () => {
    expect(yearHours(LUNAR)).toBe(6400)
    expect(unitsPerYear(LUNAR)).toEqual({ year: 1, quarter: 4, month: 13, day: 320, hour: 6400 })
  })

  it('ignores the leap rule and uses the listed days', () => {
    expect(daysIn(LUNAR, 1, 2000)).toBe(24)
    expect(daysIn(LUNAR, 12)).toBe(20)
  })

  it('steps by 20 hours from one day to the next', () => {
    const first = indexAt(LUNAR, { year: 0, month: 1, day: 1, hour: 0 })
    expect(indexAt(LUNAR, { year: 0, month: 1, day: 2, hour: 0 })).toBe(first + 20)
    expect(dateAtIndex(LUNAR, first + 19)).toEqual({ year: 0, month: 1, day: 1, hour: 19 })
  })

  it('round trips every sampled hour and keeps the parts in range', () => {
    for (const hours of SAMPLE_HOURS) {
      const date = dateAtIndex(LUNAR, hours)
      expect(indexAt(LUNAR, date)).toBe(hours)
      expect(date.month).toBeGreaterThanOrEqual(1)
      expect(date.month).toBeLessThanOrEqual(13)
      expect(date.day).toBeGreaterThanOrEqual(1)
      expect(date.day).toBeLessThanOrEqual(daysIn(LUNAR, date.month - 1))
      expect(date.hour).toBeGreaterThanOrEqual(0)
      expect(date.hour).toBeLessThan(20)
    }
  })

  it.each([0, 1234, -777, -50])('maps with offset %i and inverts it', (offset) => {
    const origin = indexAt(LUNAR, { year: 0, month: 1, day: 1, hour: 0 })
    for (const hours of SAMPLE_HOURS.slice(0, 50)) {
      const date = dateAtIndex(LUNAR, hours)
      expect(absoluteHours(LUNAR, offset, date)).toBe(offset + hours - origin)
      expect(partsAtAbsolute(LUNAR, offset, offset + hours - origin)).toEqual(date)
    }
  })

  it.each([1234, -777])('maps its own year 0 to exactly the offset %i', (offset) => {
    expect(absoluteHours(LUNAR, offset, { year: 0, month: 1, day: 1, hour: 0 })).toBe(offset)
    expect(partsAtAbsolute(LUNAR, offset, offset)).toEqual({ year: 0, month: 1, day: 1, hour: 0 })
  })
})

describe('unitsPerYear', () => {
  it('averages the leap day over 400 years for the Gregorian ruleset', () => {
    expect(unitsPerYear(GREGORIAN).day).toBeCloseTo(365.2425)
    expect(unitsPerYear(GREGORIAN).hour).toBeCloseTo(365.2425 * 24)
  })
})
