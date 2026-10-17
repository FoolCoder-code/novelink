import { describe, expect, it } from 'vitest'
import { precisionOf, pxPerYear, rangeOf, snapToUnit, tickLabel, TICK_PX, unitCount } from './scale'

describe('scale zoom', () => {
  it('spaces every scale tick TICK_PX apart', () => {
    expect(pxPerYear('year')).toBe(TICK_PX)
    expect(pxPerYear('quarter')).toBe(4 * TICK_PX)
    expect(pxPerYear('month')).toBe(12 * TICK_PX)
  })
})

describe('tickLabel', () => {
  it('labels years, quarters and months', () => {
    expect(tickLabel('year', 417, 0)).toBe('Y417')
    expect(tickLabel('quarter', 417, 2)).toBe('Y417 Q3')
    expect(tickLabel('month', 417, 8)).toBe('Y417-09')
  })
})

describe('snapToUnit', () => {
  it('snaps to the start of the year, quarter or month that holds the position', () => {
    expect(snapToUnit(417.6, 'year')).toEqual({ year: 417, month: null, day: null, hour: null })
    expect(snapToUnit(417.6, 'quarter')).toEqual({ year: 417, month: 7, day: null, hour: null })
    expect(snapToUnit(417.6, 'month')).toEqual({ year: 417, month: 8, day: null, hour: null })
  })

  it('keeps a position on a unit boundary in that unit despite float error', () => {
    expect(snapToUnit(417 + 4 / 12, 'month').month).toBe(5)
    expect(snapToUnit(417 + 3 / 12, 'quarter').month).toBe(4)
  })

  it('snaps positions before year 0 and before the axis start downward', () => {
    expect(snapToUnit(-0.5, 'year')).toEqual({ year: -1, month: null, day: null, hour: null })
  })

  it('reports the precision a snapped date carries', () => {
    expect(precisionOf('year')).toBe('year')
    expect(precisionOf('quarter')).toBe('month')
    expect(precisionOf('month')).toBe('month')
  })
})

describe('unitCount', () => {
  it('counts the units from the start unit through the end unit', () => {
    expect(unitCount(417.1, 417.1, 'month')).toBe(1)
    expect(unitCount(417 + 1 / 12, 417 + 4 / 12, 'month')).toBe(4)
    expect(unitCount(415.5, 417.5, 'year')).toBe(3)
  })
})

describe('rangeOf', () => {
  it('snaps a drag to whole units, start first whatever the drag direction', () => {
    const forward = rangeOf(417.1, 417 + 4 / 12 + 0.02, 'month')
    const backward = rangeOf(417 + 4 / 12 + 0.02, 417.1, 'month')
    expect(forward).toEqual(backward)
    expect(forward.start).toEqual({ year: 417, month: 2, day: null, hour: null })
    expect(forward.end).toEqual({ year: 417, month: 5, day: null, hour: null })
    expect(forward.units).toBe(4)
  })

  it('turns a span inside one unit into a point', () => {
    expect(rangeOf(416.2, 416.6, 'year')).toEqual({
      start: { year: 416, month: null, day: null, hour: null },
      end: null,
      units: 1,
    })
  })
})
