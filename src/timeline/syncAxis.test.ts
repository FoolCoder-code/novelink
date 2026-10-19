import { describe, expect, it } from 'vitest'
import type { Ruleset } from '@/db/calendar'
import { ordinal } from './date'
import { pxPerYear, syncPosition, type AxisCalendar } from './syncAxis'
import { GREGORIAN } from './rulesetMath'

function calendar(id: string, hoursPerDay: number, days: number[], leap: Ruleset['leap'] = 'none'): Ruleset {
  return {
    id,
    name: id,
    hoursPerDay,
    minutesPerHour: 60,
    months: days.map((count, i) => ({ name: `M${i + 1}`, days: count })),
    leap,
    offsetHours: 0,
  }
}

const LUNAR = calendar('lunar13', 20, [25, 24, 26, 25, 24, 26, 25, 24, 26, 25, 24, 26, 20])
const TWELVE = calendar('twelve', 24, [30, 31, 28, 31, 30, 29, 31, 30, 31, 28, 30, 27])
/** The ruleset's own offset field is set on purpose, so a test fails if `syncPosition` reads it instead of the argument. */
const SKEWED = { ...LUNAR, offsetHours: 999 }

const CALENDARS: AxisCalendar[] = [
  { ruleset: GREGORIAN, offsetHours: 0 },
  { ruleset: GREGORIAN, offsetHours: 24 },
  { ruleset: GREGORIAN, offsetHours: 3e10 },
  { ruleset: TWELVE, offsetHours: 1234 },
  { ruleset: TWELVE, offsetHours: -777 },
  { ruleset: LUNAR, offsetHours: 0 },
  { ruleset: LUNAR, offsetHours: 1234 },
  { ruleset: LUNAR, offsetHours: -777 },
  { ruleset: LUNAR, offsetHours: 3e10 },
  { ruleset: SKEWED, offsetHours: -50 },
]
const POSITIONS = [-400.3, -1.5, 0, 0.25, 1970.5, 2026.73, 3000.999]

describe('syncPosition', () => {
  it('leaves a position alone on the same calendar and offset', () => {
    for (const p of POSITIONS) {
      const same = syncPosition({ position: p, from: CALENDARS[0], to: CALENDARS[0] })
      expect(Math.abs(same - p)).toBeLessThan(1e-9)
    }
  })

  it('moves a Gregorian position across a 24-hour offset', () => {
    const shifted = syncPosition({ position: 2000, from: CALENDARS[0], to: CALENDARS[1] })
    expect(shifted).toBeCloseTo(1999 + 8736 / 8760, 9)
  })

  it('returns to the start position from every pair of calendars', () => {
    for (const from of CALENDARS) {
      for (const to of CALENDARS) {
        for (const p of POSITIONS) {
          const there = syncPosition({ position: p, from, to })
          const back = syncPosition({ position: there, from: to, to: from })
          expect(Math.abs(back - p)).toBeLessThan(1e-6)
        }
      }
    }
  })

  it('reads the offset argument, not the ruleset field', () => {
    const viaSkewed = syncPosition({ position: 5.25, from: { ruleset: SKEWED, offsetHours: 0 }, to: CALENDARS[0] })
    const viaLunar = syncPosition({ position: 5.25, from: { ruleset: LUNAR, offsetHours: 0 }, to: CALENDARS[0] })
    expect(viaSkewed).toBe(viaLunar)
  })
})

describe('pxPerYear of a block', () => {
  it('multiplies the pixels per hour by the common-year hours of its calendar', () => {
    expect(pxPerYear(1, GREGORIAN)).toBe(8760)
    expect(pxPerYear(2, GREGORIAN)).toBe(17520)
    expect(pxPerYear(3, LUNAR)).toBe(3 * 6400)
    expect(pxPerYear(0.5, TWELVE)).toBe(0.5 * 356 * 24)
  })

  it('is consistent with the ordinal of its calendar', () => {
    expect(pxPerYear(1, LUNAR) * (ordinal({ year: 5, month: 2, day: 1, hour: 0 }, LUNAR) - 5)).toBe(500)
  })
})
