import { describe, expect, it } from 'vitest'
import {
  FADE_MIN,
  FISH_MAX,
  clampDay,
  clampYear,
  jumpYear,
  labelOpacity,
  parseYear,
  fisheyeGrowth,
  moveSlot,
  ringFraction,
  sectorSpans,
  slotAt,
  slotDistance,
  stepMonth,
  wheelWindow,
} from './logic'

describe('wheelWindow', () => {
  it('shows every month in order when there are 12 or fewer', () => {
    expect(wheelWindow(5, 2, 0)).toEqual([0, 1, 2, 3, 4])
    expect(wheelWindow(12, 7, 3)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
  })

  it('keeps the selected month in its slot while the window slides', () => {
    for (let slot = 0; slot < 12; slot++) {
      expect(wheelWindow(13, 7, slot)[slot]).toBe(7)
    }
  })

  it('wraps the window over the end of a 13-month list', () => {
    expect(wheelWindow(13, 5, 3)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 0])
    expect(wheelWindow(13, 12, 0)).toEqual([12, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  })
})

describe('moveSlot', () => {
  it('moves one slot inside the ring', () => {
    expect(moveSlot(13, 5, 1)).toBe(6)
    expect(moveSlot(13, 6, -1)).toBe(5)
  })

  it('stays on the edge slot past the first or last visible slot', () => {
    expect(moveSlot(13, 11, 1)).toBe(11)
    expect(moveSlot(13, 0, -1)).toBe(0)
  })

  it('cycles the slot over a list of 12 or fewer months', () => {
    expect(moveSlot(5, 4, 1)).toBe(0)
    expect(moveSlot(5, 0, -1)).toBe(4)
  })
})

describe('sectorSpans', () => {
  it('splits the full turn in proportion to the days', () => {
    const spans = sectorSpans([1, 1, 2])
    expect(spans[0].from).toBe(0)
    expect(spans[0].to).toBeCloseTo(0.25)
    expect(spans[1].to).toBeCloseTo(0.5)
    expect(spans[2].to).toBe(1)
  })

  it('normalises the visible days to one full turn', () => {
    const days = [28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28]
    const visible = wheelWindow(13, 0, 0).map((i) => days[i])
    const spans = sectorSpans(visible)
    expect(spans.at(-1)!.to).toBe(1)
    expect(spans[3].to - spans[3].from).toBeCloseTo(1 / 12)
  })
})

describe('slotDistance', () => {
  it('measures the cyclic distance over a full ring', () => {
    expect(slotDistance(5, 0, 4)).toBe(1)
  })

  it('wraps over the window too, so the slots either side of the seam are adjacent', () => {
    expect(slotDistance(13, 1, 10)).toBe(3)
    expect(slotDistance(13, 0, 11)).toBe(1)
  })
})

describe('fisheye', () => {
  it('grows the selected sector by FISH_MAX and fades nothing', () => {
    expect(fisheyeGrowth(0)).toBe(FISH_MAX)
    expect(labelOpacity(0)).toBe(1)
  })

  it('stays within its bounds at every distance', () => {
    for (let d = 0; d <= 20; d++) {
      expect(fisheyeGrowth(d)).toBeGreaterThanOrEqual(0)
      expect(fisheyeGrowth(d)).toBeLessThanOrEqual(FISH_MAX)
      expect(labelOpacity(d)).toBeGreaterThanOrEqual(FADE_MIN)
      expect(labelOpacity(d)).toBeLessThanOrEqual(1)
    }
  })

  it('keeps the slot across the seam next to the selection', () => {
    expect(labelOpacity(slotDistance(13, 0, 11))).toBe(labelOpacity(1))
  })

  it('reaches no growth at FISH_REACH months away', () => {
    expect(fisheyeGrowth(3)).toBe(0)
  })
})

describe('ringFraction and slotAt', () => {
  it('measures the clockwise fraction from the top', () => {
    expect(ringFraction(0, -1)).toBeCloseTo(0)
    expect(ringFraction(1, 0)).toBeCloseTo(0.25)
    expect(ringFraction(0, 1)).toBeCloseTo(0.5)
    expect(ringFraction(-1, 0)).toBeCloseTo(0.75)
  })

  it('finds the slot whose span holds the fraction', () => {
    const spans = sectorSpans([1, 1, 2])
    expect(slotAt(spans, 0)).toBe(0)
    expect(slotAt(spans, 0.3)).toBe(1)
    expect(slotAt(spans, 0.99)).toBe(2)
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
