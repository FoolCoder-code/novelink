import { describe, expect, it } from 'vitest'
import type { EventDate } from '@/api/timeline'
import type { Ruleset } from '@/db/calendar'
import { candidateSpan, dateAtUnit, describeSpan, endAfter, keyboardSpan, scheduleDate, type Span } from './drag'
import { TICK_PX } from './scale'

/** Thirteen months: twelve of 30 days and a 28-day thirteenth. 20 hours a day, no leap day. */
const CAL: Ruleset = {
  id: 'thirteen',
  name: 'Thirteen',
  hoursPerDay: 20,
  minutesPerHour: 60,
  months: [...Array.from({ length: 12 }, (_, i) => ({ name: `M${i + 1}`, days: 30 })), { name: 'M13', days: 28 }],
  leap: 'none',
  offsetHours: 0,
}

const at = (year: number, month: number, day: number, hour: number | null = null): EventDate => ({ year, month, day, hour })
const point = (date: EventDate): Span => ({ start: date, end: null })

describe('dateAtUnit on a 13-month calendar', () => {
  it('clamps a day past the end of month 13 to its 28 days', () => {
    expect(dateAtUnit(12, 'month', at(0, 13, 30, 0), CAL)).toEqual(at(0, 13, 28, 0))
  })

  it('keeps a day that month 2 of this calendar has, since its months are 30 days', () => {
    expect(dateAtUnit(1, 'month', at(0, 2, 30, 0), CAL)).toEqual(at(0, 2, 30, 0))
  })

  it('treats quarter as month, since the year has thirteen months', () => {
    expect(dateAtUnit(2, 'quarter', at(0, 2, 5, 0), CAL)).toEqual(at(0, 3, 5, 0))
  })
})

describe('drag snapping on a 13-month calendar', () => {
  it('snaps a day drag to the next day of month 13', () => {
    const axis = { from: 0, pxPerYear: TICK_PX * 388, scale: 'day' as const }
    expect(candidateSpan('move', point(at(0, 13, 27, 0)), 120, axis, false, CAL).start).toEqual(at(0, 13, 28, 0))
  })

  it('clamps a kept day when a month drag lands on month 13', () => {
    const axis = { from: 0, pxPerYear: TICK_PX * 13, scale: 'month' as const }
    const moved = candidateSpan('move', point(at(0, 12, 30, 0)), 120, axis, true, CAL)
    expect(moved).toEqual({ start: at(0, 13, 28, 0), end: null })
  })

  it('snaps a scheduled position into day 1 and the last day of month 13', () => {
    expect(scheduleDate((360 + 0.3) / 388, 'day', CAL)).toEqual(at(0, 13, 1, 0))
    expect(scheduleDate(387.6 / 388, 'day', CAL)).toEqual(at(0, 13, 28, 0))
  })

  it('steps a keyboard move from day 30 of month 12 into a clamped day of month 13', () => {
    expect(keyboardSpan('move', point(at(0, 12, 30, 0)), 1, 'month', CAL)).toEqual({ start: at(0, 13, 28, 0), end: null })
  })

  it('steps a keyboard quarter move on thirteen months as a month move, and ends', () => {
    expect(keyboardSpan('move', point(at(0, 2, 5, 0)), 1, 'quarter', CAL).start).toEqual(at(0, 3, 5, 0))
  })

  it('keeps a moved range duration counted in the calendar', () => {
    expect(endAfter({ start: at(0, 1, 1), end: at(0, 1, 2) }, at(0, 13, 1), CAL)).toEqual(at(0, 13, 2, 0))
  })
})

describe('describeSpan on a 13-month calendar', () => {
  it('counts thirteen months from year 0 to year 1', () => {
    expect(describeSpan({ start: at(0, 1, 1), end: at(1, 1, 1) }, 'month', CAL)).toEqual([
      'Y0-01 → Y1-01 · 13 個月',
      'Y0-01 → Y1-01 · 13 months',
    ])
  })
})
