import { describe, expect, it } from 'vitest'
import type { EventDate } from '@/api/timeline'
import { indexAt, ordinal } from './date'
import {
  AXIS_LIMIT,
  clampStart,
  limitSpan,
  unitOfDate,
  precisionOf,
  pxPerYear,
  rangeOf,
  SCALES,
  snapToUnit,
  stepStart,
  ticksPerYear,
  tickLabel,
  TICK_PX,
  unitName,
} from './scale'

const at = (year: number, month: number | null = null, day: number | null = null, hour: number | null = null): EventDate => ({
  year,
  month,
  day,
  hour,
})

const d = (year: number, month: number | null = null, day: number | null = null, hour: number | null = null): EventDate => ({
  year,
  month,
  day,
  hour,
})

describe('unitOfDate', () => {
  it('counts units of every scale from year 0', () => {
    expect(unitOfDate(d(417, 3), 'month')).toBe(417 * 12 + 2)
    expect(unitOfDate(d(417, 5), 'quarter')).toBe(417 * 4 + 1)
    expect(unitOfDate(d(417, 5, 9, 4), 'year')).toBe(417)
    expect(unitOfDate(d(417), 'month')).toBe(417 * 12)
    expect(unitOfDate(d(417, 3, 14, 5), 'day')).toBe(indexAt(d(417, 3, 14), 'day'))
    expect(unitOfDate(d(417, 3, 14, 5), 'hour')).toBe(indexAt(d(417, 3, 14, 5), 'hour'))
  })

  it('treats missing day and hour as the first ones', () => {
    expect(unitOfDate(d(417, 3), 'day')).toBe(indexAt(d(417, 3, 1), 'day'))
    expect(unitOfDate(d(417, 3, 14), 'hour')).toBe(indexAt(d(417, 3, 14), 'hour'))
  })
})

describe('scale zoom', () => {
  it('spaces every scale tick TICK_PX apart', () => {
    expect(pxPerYear('year')).toBe(TICK_PX)
    expect(pxPerYear('quarter')).toBe(4 * TICK_PX)
    expect(pxPerYear('month')).toBe(12 * TICK_PX)
    expect(pxPerYear('day')).toBeCloseTo(365.2425 * TICK_PX)
    expect(pxPerYear('hour')).toBeCloseTo(365.2425 * 24 * TICK_PX)
  })

  it('offers all five scales, coarse on the right', () => {
    expect(SCALES).toEqual(['hour', 'day', 'month', 'quarter', 'year'])
    expect(ticksPerYear('hour')).toBeCloseTo(365.2425 * 24)
    expect(ticksPerYear('day')).toBeCloseTo(365.2425)
    expect(SCALES.slice(2).map(ticksPerYear)).toEqual([12, 4, 1])
  })
})

describe('tickLabel', () => {
  it('labels years, quarters and months', () => {
    expect(tickLabel('year', at(417, 1, 1, 0))).toBe('Y417')
    expect(tickLabel('quarter', at(417, 7, 1, 0))).toBe('Y417 Q3')
    expect(tickLabel('month', at(417, 9, 1, 0))).toBe('Y417-09')
  })

  it('labels days on the Gregorian calendar', () => {
    expect(tickLabel('day', at(417, 1, 1, 0))).toBe('Y417-01-01')
    expect(tickLabel('day', at(416, 2, 29, 0))).toBe('Y416-02-29')
  })

  it('labels hours from the start of their day', () => {
    expect(tickLabel('hour', at(417, 1, 1, 0))).toBe('Y417-01-01 00:00')
    expect(tickLabel('hour', at(417, 1, 2, 6))).toBe('Y417-01-02 06:00')
  })
})

describe('snapToUnit', () => {
  it('snaps to the start of the year, quarter or month that holds the position', () => {
    expect(snapToUnit(417.6, 'year')).toEqual({ year: 417, month: null, day: null, hour: null })
    expect(snapToUnit(417.6, 'quarter')).toEqual({ year: 417, month: 7, day: null, hour: null })
    expect(snapToUnit(417.6, 'month')).toEqual({ year: 417, month: 8, day: null, hour: null })
  })

  it('snaps to the day that holds the position', () => {
    expect(snapToUnit(ordinal(at(417, 8, 14)) + 0.5 / 365, 'day')).toEqual({ year: 417, month: 8, day: 14, hour: null })
  })

  it('snaps to the hour that holds the position', () => {
    expect(snapToUnit(ordinal(at(417, 8, 14, 6)) + 0.5 / (365 * 24), 'hour')).toEqual({
      year: 417,
      month: 8,
      day: 14,
      hour: 6,
    })
  })

  it('keeps a position on a unit boundary in that unit despite float error', () => {
    expect(snapToUnit(ordinal(at(417, 5, 1)), 'month').month).toBe(5)
    expect(snapToUnit(ordinal(at(417, 4, 1)), 'quarter').month).toBe(4)
    expect(snapToUnit(ordinal(at(417, 2, 1)), 'day')).toEqual({ year: 417, month: 2, day: 1, hour: null })
    expect(snapToUnit(ordinal(at(417, 1, 2, 0)), 'hour')).toEqual({ year: 417, month: 1, day: 2, hour: 0 })
  })

  it('snaps positions before year 0 and before the axis start downward', () => {
    expect(snapToUnit(-0.5, 'year')).toEqual({ year: -1, month: null, day: null, hour: null })
  })

  it('reports the precision a snapped date carries', () => {
    expect(precisionOf('year')).toBe('year')
    expect(precisionOf('quarter')).toBe('month')
    expect(precisionOf('month')).toBe('month')
    expect(precisionOf('day')).toBe('day')
    expect(precisionOf('hour')).toBe('hour')
  })
})

describe('rangeOf', () => {
  it('snaps a drag to whole units, start first whatever the drag direction', () => {
    const a = ordinal(at(417, 2, 10))
    const b = ordinal(at(417, 5, 10))
    const forward = rangeOf(a, b, 'month')
    const backward = rangeOf(b, a, 'month')
    expect(forward).toEqual(backward)
    expect(forward.start).toEqual({ year: 417, month: 2, day: null, hour: null })
    expect(forward.end).toEqual({ year: 417, month: 5, day: null, hour: null })
    expect(forward.units).toBe(3)
  })

  it('counts day and hour boundaries', () => {
    const range = rangeOf(ordinal(at(417, 2, 1)), ordinal(at(417, 2, 4)) + 0.5 / 365, 'day')
    expect(range.start).toEqual({ year: 417, month: 2, day: 1, hour: null })
    expect(range.end).toEqual({ year: 417, month: 2, day: 4, hour: null })
    expect(range.units).toBe(3)
    expect(rangeOf(ordinal(at(417, 1, 1, 0)), ordinal(at(417, 1, 1, 5)), 'hour').units).toBe(5)
  })

  it('turns a span inside one unit into a point', () => {
    expect(rangeOf(416.2, 416.6, 'year')).toEqual({
      start: { year: 416, month: null, day: null, hour: null },
      end: null,
      units: 0,
    })
  })

  it('counts the boundaries a range crosses, matching the width the layout draws', () => {
    expect(rangeOf(416.1, 419.9, 'year').units).toBe(3)
    expect(rangeOf(417, 418, 'quarter').units).toBe(4)
  })
})

describe('unitName', () => {
  it('names day and hour in both languages', () => {
    expect(unitName('day')).toEqual(['日', 'day'])
    expect(unitName('hour')).toEqual(['時', 'hour'])
  })
})

describe('limit span', () => {
  it('bounds the window at the technical limit, not at the events', () => {
    expect(limitSpan(3)).toEqual({ from: -AXIS_LIMIT, to: AXIS_LIMIT, viewYears: 3 })
    expect(clampStart(1e9, limitSpan(3))).toBe(AXIS_LIMIT - 3)
    expect(clampStart(-1e9, limitSpan(3))).toBe(-AXIS_LIMIT)
  })

  it('steps past year 0 and past any event, so the arrows keep moving', () => {
    expect(stepStart(0, -1, 'year', limitSpan(3))).toBe(-1)
    expect(stepStart(5000, 1, 'year', limitSpan(3))).toBe(5001)
  })
})

describe('window stepping', () => {
  const span = { from: 410, to: 420, viewYears: 3 }

  it('moves by whole units of the current scale', () => {
    expect(stepStart(412, 1, 'year', span)).toBe(413)
    expect(stepStart(412, 10, 'month', span)).toBeCloseTo(412 + 10 / 12)
    expect(stepStart(412, -1, 'day', span)).toBeCloseTo(412 - 1 / 365.2425)
  })

  it('clamps at the start and at the end, where the last event end is the right edge', () => {
    expect(stepStart(411, -10, 'year', span)).toBe(410)
    expect(stepStart(416, 10, 'year', span)).toBe(417)
    expect(clampStart(-Infinity, span)).toBe(410)
    expect(clampStart(Infinity, span)).toBe(417)
  })

  it('stays at the start when the axis is narrower than the viewport', () => {
    expect(clampStart(Infinity, { from: 410, to: 411, viewYears: 3 })).toBe(410)
  })

  it('returns the same start at an edge, so the arrow can be disabled', () => {
    expect(stepStart(410, -1, 'year', span)).toBe(410)
    expect(stepStart(417, 1, 'year', span)).toBe(417)
  })
})
