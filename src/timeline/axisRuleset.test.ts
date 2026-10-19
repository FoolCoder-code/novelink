import { describe, expect, it } from 'vitest'
import type { EventDate } from '@/api/timeline'
import type { Ruleset } from '@/db/calendar'
import { dateAtPosition, ordinal, yearLength } from './date'
import { GREGORIAN } from './rulesetMath'
import { snapToUnit, stepStart, ticksBetween, ticksPerYearOn, unitStart, type AxisSpan } from './scale'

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

/** 13 months of 320 days in all, with 20-hour days. */
const LUNAR = calendar('lunar13', 20, [25, 24, 26, 25, 24, 26, 25, 24, 26, 25, 24, 26, 20])
/** 12 months of unequal lengths, 356 days, with 24-hour days. */
const TWELVE = calendar('twelve', 24, [30, 31, 28, 31, 30, 29, 31, 30, 31, 28, 30, 27])

const at = (year: number, month: number | null = null, day: number | null = null, hour: number | null = null): EventDate => ({
  year,
  month,
  day,
  hour,
})

describe('ordinal on a custom ruleset', () => {
  it('places each month by its own length in 20-hour days', () => {
    expect(ordinal(at(5, 1, 1, 0), LUNAR)).toBe(5)
    expect(ordinal(at(5, 1, 2, 0), LUNAR)).toBe(5 + 20 / 6400)
    expect(ordinal(at(5, 2, 1, 0), LUNAR)).toBe(5 + (25 * 20) / 6400)
    expect(ordinal(at(5, 13, 20, 19), LUNAR)).toBe(5 + 6399 / 6400)
  })

  it('places months of 12-month calendars by their own lengths', () => {
    expect(ordinal(at(5, 2, 1, 0), TWELVE)).toBe(5 + (30 * 24) / (356 * 24))
    expect(ordinal(at(-3, 12, 27, 0), TWELVE)).toBe(-3 + 355 / 356)
  })
})

describe('dateAtPosition on a custom ruleset', () => {
  it('inverts ordinal for every month and hour', () => {
    const cases: [Ruleset, EventDate[]][] = [
      [LUNAR, [at(5, 1, 1, 0), at(5, 2, 1, 0), at(-3, 13, 20, 19), at(7, 6, 15, 7)]],
      [TWELVE, [at(5, 1, 1, 0), at(5, 2, 1, 0), at(7, 6, 15, 7), at(0, 12, 27, 23)]],
    ]
    for (const [ruleset, dates] of cases) {
      for (const date of dates) expect(dateAtPosition(ordinal(date, ruleset), ruleset)).toEqual(date)
    }
  })

  it('reads a position as the hour it falls in', () => {
    expect(dateAtPosition(5 + 500 / 6400, LUNAR)).toEqual(at(5, 2, 1, 0))
    expect(dateAtPosition(5 + 6399.5 / 6400, LUNAR)).toEqual(at(5, 13, 20, 19))
  })
})

describe('yearLength on a custom ruleset', () => {
  it('returns the days of the year, with no leap day unless the rule asks for one', () => {
    expect(yearLength(7, LUNAR)).toBe(320)
    expect(yearLength(-3, TWELVE)).toBe(356)
    expect(yearLength(2000, { ...GREGORIAN, leap: 'none' })).toBe(365)
  })

  it('keeps the Gregorian leap rule when the calendar asks for it', () => {
    expect(yearLength(2000, GREGORIAN)).toBe(366)
    expect(yearLength(1900, GREGORIAN)).toBe(365)
    expect(yearLength(-4)).toBe(366)
  })
})

describe('scale ticks on a custom ruleset', () => {
  it('counts ticks per year on each scale', () => {
    expect(ticksPerYearOn('year', LUNAR)).toBe(1)
    expect(ticksPerYearOn('month', LUNAR)).toBe(13)
    expect(ticksPerYearOn('day', LUNAR)).toBe(320)
    expect(ticksPerYearOn('hour', LUNAR)).toBe(6400)
    expect(ticksPerYearOn('month', TWELVE)).toBe(12)
    expect(ticksPerYearOn('hour', TWELVE)).toBe(356 * 24)
  })

  it('falls back to month ticks for quarters when the year does not have 12 months', () => {
    expect(ticksPerYearOn('quarter', LUNAR)).toBe(13)
    expect(ticksPerYearOn('quarter', TWELVE)).toBe(4)
    expect(ticksBetween(0, 1, 'quarter', LUNAR)).toEqual(ticksBetween(0, 1, 'month', LUNAR))
    expect(snapToUnit(0.5, 'quarter', LUNAR)).toEqual(snapToUnit(0.5, 'month', LUNAR))
    expect(unitStart(66, 'quarter', LUNAR)).toEqual(unitStart(66, 'month', LUNAR))
  })

  it('places one month tick per month, at its own length', () => {
    const ticks = ticksBetween(5, 6, 'month', LUNAR)
    expect(ticks).toHaveLength(14)
    expect(ticks[0].label).toBe('Y5-01')
    expect(ticks[12].label).toBe('Y5-13')
    expect(ticks[13]).toEqual({ position: 6, label: 'Y6-01' })
    const starts = [0, 25, 49, 75, 100, 124, 150, 175, 199, 225, 250, 274, 300, 320]
    ticks.forEach((tick, k) => expect(tick.position).toBeCloseTo(5 + (starts[k] ?? 320) / 320, 12))
  })

  it('spaces day and hour ticks by the calendar hours per day', () => {
    const days = ticksBetween(3, 4, 'day', LUNAR)
    expect(days).toHaveLength(321)
    expect(days[1].position - days[0].position).toBeCloseTo(1 / 320, 12)
    expect(days[0].label).toBe('Y3-01-01')
    const hours = ticksBetween(3, 3.01, 'hour', LUNAR)
    expect(hours[1].position - hours[0].position).toBeCloseTo(1 / 6400, 12)
  })

  it('moves a window by its own scale units', () => {
    const span: AxisSpan = { from: 0, to: 10, viewYears: 3 }
    expect(stepStart(5, 1, 'month', span, LUNAR)).toBeCloseTo(5 + 1 / 13, 12)
    expect(stepStart(5, 1, 'year', span, LUNAR)).toBe(6)
  })
})
