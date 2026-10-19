import { describe, expect, it } from 'vitest'
import {
  FADE_MIN,
  FISH_MAX,
  MAX_SLICES,
  clampDay,
  clampYear,
  fisheyeGrowth,
  jumpYear,
  labelOpacity,
  parseYear,
  pointerOffset,
  sliceCount,
  sliceOffset,
  stepMonth,
  stepsBetween,
  wrapIndex,
} from './logic'

/** Month index shown at each slice, with the disc turned to `pos`. */
const shownAt = (months: number, pos: number) => {
  const slices = sliceCount(months)
  return Array.from({ length: slices }, (_, k) => wrapIndex(pos + sliceOffset(months, pos, k), months))
}

describe('sliceCount', () => {
  it('cuts the disc into one slice per month, up to MAX_SLICES', () => {
    expect(MAX_SLICES).toBe(12)
    expect([5, 7, 12, 13].map(sliceCount)).toEqual([5, 7, 12, 12])
  })
})

describe('sliceOffset', () => {
  it('puts the selected month at offset 0 and the next month one slice on', () => {
    expect(sliceOffset(12, 3, 3)).toBe(0)
    expect(sliceOffset(12, 3, 4)).toBe(1)
    expect(sliceOffset(12, 3, 2)).toBe(-1)
  })

  it('shows 12 consecutive months on a longer calendar, 5 before and 6 after the selection', () => {
    expect(shownAt(13, 0)).toEqual([0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12])
    expect(shownAt(20, 10)).toEqual([12, 13, 14, 15, 16, 5, 6, 7, 8, 9, 10, 11])
    expect(shownAt(20, 10).sort((a, b) => a - b)).toEqual([5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])
  })

  it('shows each month once on a calendar of 12 or fewer', () => {
    expect(shownAt(5, 2).slice().sort()).toEqual([0, 1, 2, 3, 4])
    expect(shownAt(7, 6).slice().sort()).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(shownAt(12, 11).slice().sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
  })

  it('wraps the window cyclically past the last month', () => {
    expect(shownAt(13, 12)).toEqual([12, 0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 11])
  })
})

describe('stepsBetween', () => {
  it('takes the shorter way round a calendar', () => {
    expect(stepsBetween(0, 1, 12)).toBe(1)
    expect(stepsBetween(11, 0, 12)).toBe(1)
    expect(stepsBetween(0, 11, 12)).toBe(-1)
    expect(stepsBetween(0, 5, 7)).toBe(-2)
  })
})

describe('pointerOffset', () => {
  it('reads the slice under a pointer angle, with 9 o clock at zero', () => {
    expect(pointerOffset(12, Math.PI)).toBe(0)
    expect(pointerOffset(12, Math.PI - (2 * Math.PI) / 12)).toBe(1)
    expect(pointerOffset(12, Math.PI + (2 * Math.PI) / 12)).toBe(-1)
  })

  it('gives every slice the same angle on a 7-month calendar', () => {
    const step = (2 * Math.PI) / 7
    expect(pointerOffset(7, Math.PI - 2 * step)).toBe(2)
    expect(pointerOffset(7, Math.PI + 3 * step)).toBe(-3)
  })
})

describe('fisheye', () => {
  it('grows only the selected slice by FISH_MAX', () => {
    expect(fisheyeGrowth(0)).toBe(FISH_MAX)
    expect(fisheyeGrowth(1)).toBe(0)
    expect(fisheyeGrowth(3)).toBe(0)
  })

  it('fades the labels by distance down to the floor', () => {
    expect(labelOpacity(0)).toBe(1)
    expect(labelOpacity(2)).toBeCloseTo(0.6)
    expect(labelOpacity(20)).toBe(FADE_MIN)
  })
})

describe('clampDay', () => {
  it('keeps the day between 1 and the month length', () => {
    expect(clampDay(0, 30)).toBe(1)
    expect(clampDay(31, 30)).toBe(30)
    expect(clampDay(12, 30)).toBe(12)
  })
})

describe('clampDay', () => {
  it('keeps the day between 1 and the month length', () => {
    expect(clampDay(0, 28)).toBe(1)
    expect(clampDay(31, 30)).toBe(30)
    expect(clampDay(15, 31)).toBe(15)
  })
})

describe('stepMonth', () => {
  it('wraps past the last month back to the first, and back', () => {
    expect(stepMonth(11, 1, 12)).toBe(0)
    expect(stepMonth(0, -1, 12)).toBe(11)
    expect(stepMonth(12, 1, 13)).toBe(0)
  })

  it('wraps a large step', () => {
    expect(stepMonth(3, -30, 12)).toBe(9)
  })
})

describe('years', () => {
  it('jumps by the delta', () => {
    expect(jumpYear(5, 10)).toBe(15)
    expect(jumpYear(0, -1000)).toBe(-1000)
  })

  it('clamps the jump to the year range', () => {
    expect(jumpYear(99990, 1000)).toBe(99999)
    expect(jumpYear(-99990, -1000)).toBe(-99999)
    expect(clampYear(100000)).toBe(99999)
  })

  it('parses a typed whole year and refuses anything else', () => {
    expect(parseYear('417')).toBe(417)
    expect(parseYear(' -5 ')).toBe(-5)
    expect(parseYear('')).toBeNull()
    expect(parseYear('1e3')).toBeNull()
    expect(parseYear('+5')).toBeNull()
    expect(parseYear('123456')).toBeNull()
  })
})
