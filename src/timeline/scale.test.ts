import { describe, expect, it } from 'vitest'
import {
  clampStart,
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

describe('scale zoom', () => {
  it('spaces every scale tick TICK_PX apart', () => {
    expect(pxPerYear('year')).toBe(TICK_PX)
    expect(pxPerYear('quarter')).toBe(4 * TICK_PX)
    expect(pxPerYear('month')).toBe(12 * TICK_PX)
    expect(pxPerYear('day')).toBe(372 * TICK_PX)
    expect(pxPerYear('hour')).toBe(372 * 24 * TICK_PX)
  })

  it('offers all five scales, coarse on the right', () => {
    expect(SCALES).toEqual(['hour', 'day', 'month', 'quarter', 'year'])
    expect(SCALES.map(ticksPerYear)).toEqual([372 * 24, 372, 12, 4, 1])
  })
})

describe('tickLabel', () => {
  it('labels years, quarters and months', () => {
    expect(tickLabel('year', 417, 0)).toBe('Y417')
    expect(tickLabel('quarter', 417, 2)).toBe('Y417 Q3')
    expect(tickLabel('month', 417, 8)).toBe('Y417-09')
  })

  it('labels days with the 31-day month placement', () => {
    expect(tickLabel('day', 417, 0)).toBe('Y417-01-01')
    expect(tickLabel('day', 417, 31)).toBe('Y417-02-01')
    expect(tickLabel('day', 417, 371)).toBe('Y417-12-31')
  })

  it('labels hours from the start of their day', () => {
    expect(tickLabel('hour', 417, 0)).toBe('Y417-01-01 00:00')
    expect(tickLabel('hour', 417, 24 + 6)).toBe('Y417-01-02 06:00')
  })
})

describe('snapToUnit', () => {
  it('snaps to the start of the year, quarter or month that holds the position', () => {
    expect(snapToUnit(417.6, 'year')).toEqual({ year: 417, month: null, day: null, hour: null })
    expect(snapToUnit(417.6, 'quarter')).toEqual({ year: 417, month: 7, day: null, hour: null })
    expect(snapToUnit(417.6, 'month')).toEqual({ year: 417, month: 8, day: null, hour: null })
  })

  it('snaps to the day that holds the position', () => {
    const day = 417 + (31 * 7 + 13) / 372 + 0.5 / 372
    expect(snapToUnit(day, 'day')).toEqual({ year: 417, month: 8, day: 14, hour: null })
  })

  it('snaps to the hour that holds the position', () => {
    const hour = 417 + (31 * 7 + 13 + 6 / 24) / 372 + 0.5 / (372 * 24)
    expect(snapToUnit(hour, 'hour')).toEqual({ year: 417, month: 8, day: 14, hour: 6 })
  })

  it('keeps a position on a unit boundary in that unit despite float error', () => {
    expect(snapToUnit(417 + 4 / 12, 'month').month).toBe(5)
    expect(snapToUnit(417 + 3 / 12, 'quarter').month).toBe(4)
    expect(snapToUnit(417 + 31 / 372, 'day')).toEqual({ year: 417, month: 2, day: 1, hour: null })
    expect(snapToUnit(417 + 24 / 8928, 'hour')).toEqual({ year: 417, month: 1, day: 2, hour: 0 })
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
    const forward = rangeOf(417.1, 417 + 4 / 12 + 0.02, 'month')
    const backward = rangeOf(417 + 4 / 12 + 0.02, 417.1, 'month')
    expect(forward).toEqual(backward)
    expect(forward.start).toEqual({ year: 417, month: 2, day: null, hour: null })
    expect(forward.end).toEqual({ year: 417, month: 5, day: null, hour: null })
    expect(forward.units).toBe(3)
  })

  it('counts day and hour boundaries', () => {
    const range = rangeOf(417 + 31 / 372, 417 + 34 / 372, 'day')
    expect(range.start).toEqual({ year: 417, month: 2, day: 1, hour: null })
    expect(range.end).toEqual({ year: 417, month: 2, day: 4, hour: null })
    expect(range.units).toBe(3)
    expect(rangeOf(417, 417 + 5 / 8928, 'hour').units).toBe(5)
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

describe('window stepping', () => {
  const span = { from: 410, to: 420, viewYears: 3 }

  it('moves by whole units of the current scale', () => {
    expect(stepStart(412, 1, 'year', span)).toBe(413)
    expect(stepStart(412, 10, 'month', span)).toBeCloseTo(412 + 10 / 12)
    expect(stepStart(412, -1, 'day', span)).toBeCloseTo(412 - 1 / 372)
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
