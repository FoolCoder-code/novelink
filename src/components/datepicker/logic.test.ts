import { describe, expect, it } from 'vitest'
import {
  FADE_MIN,
  FISH_MAX,
  WINDOW,
  clampDay,
  clampYear,
  jumpYear,
  labelOpacity,
  parseYear,
  fisheyeGrowth,
  placeMonth,
  ringFraction,
  slotAt,
  slotDirection,
  slotDistance,
  slotMonth,
  stepMonth,
  stepSlot,
} from './logic'

describe('slotMonth', () => {
  it('shows the months in order when there are 12', () => {
    expect(Array.from({ length: WINDOW }, (_, k) => slotMonth(12, 0, k))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
  })

  it('repeats a list of fewer than 12 months cyclically to fill 12 slots', () => {
    expect(Array.from({ length: WINDOW }, (_, k) => slotMonth(5, 0, k))).toEqual([0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0, 1])
    expect(Array.from({ length: WINDOW }, (_, k) => slotMonth(7, 0, k))).toEqual([0, 1, 2, 3, 4, 5, 6, 0, 1, 2, 3, 4])
  })

  it('shows the 12 consecutive months from the window start on a longer list', () => {
    expect(Array.from({ length: WINDOW }, (_, k) => slotMonth(13, 0, k))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    expect(Array.from({ length: WINDOW }, (_, k) => slotMonth(13, 1, k))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
  })
})

describe('stepSlot', () => {
  it('moves one slot forward and back inside the ring', () => {
    expect(stepSlot(13, 0, 3, 1)).toEqual({ windowStart: 0, slot: 4 })
    expect(stepSlot(13, 0, 3, -1)).toEqual({ windowStart: 0, slot: 2 })
  })

  it('moves the window forward by one month past the last slot of a longer list', () => {
    expect(stepSlot(13, 0, 11, 1)).toEqual({ windowStart: 1, slot: 11 })
    expect(stepSlot(13, 12, 11, 1)).toEqual({ windowStart: 0, slot: 11 })
  })

  it('wraps the slot past the last slot when the list has 12 or fewer months', () => {
    expect(stepSlot(12, 0, 11, 1)).toEqual({ windowStart: 0, slot: 0 })
    expect(stepSlot(5, 0, 11, 1)).toEqual({ windowStart: 0, slot: 0 })
  })

  it('wraps back from slot 0 to slot 11 without moving the window', () => {
    expect(stepSlot(13, 3, 0, -1)).toEqual({ windowStart: 3, slot: 11 })
    expect(stepSlot(5, 0, 0, -1)).toEqual({ windowStart: 0, slot: 11 })
  })
})

describe('placeMonth', () => {
  it('keeps the window when the month is in it', () => {
    expect(placeMonth(13, 0, 5)).toEqual({ windowStart: 0, slot: 5 })
  })

  it('starts a new window at the month when it is outside the ring', () => {
    expect(placeMonth(13, 0, 12)).toEqual({ windowStart: 12, slot: 0 })
  })
})

describe('slotDirection', () => {
  it('gives the shorter way round the ring', () => {
    expect(slotDirection(0, 1)).toBe(1)
    expect(slotDirection(11, 0)).toBe(1)
    expect(slotDirection(0, 11)).toBe(-1)
    expect(slotDirection(5, 0)).toBe(-1)
  })
})

describe('slotDistance', () => {
  it('measures the cyclic distance over the ring, so the seam is no distance at all', () => {
    expect(slotDistance(1, 10)).toBe(3)
    expect(slotDistance(0, 11)).toBe(1)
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

  it('gives every slot the same 30 degrees, from its start to the next', () => {
    for (let k = 0; k < WINDOW; k++) {
      expect(slotAt(k / WINDOW + 0.001)).toBe(k)
      expect(slotAt((k + 1) / WINDOW - 0.001)).toBe(k)
    }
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
