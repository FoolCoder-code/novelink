import { describe, expect, it } from 'vitest'
import { assignTiers, estimateNameWidth, pulsePoints, pxAt, unitAt, type AxisView } from './timelineMath'

const view: AxisView = { start: 100, pxPerUnit: 4 }

describe('pxAt', () => {
  it('is zero at the start of the view', () => {
    expect(pxAt(100, view)).toBe(0)
  })

  it('grows by pxPerUnit for each unit', () => {
    expect(pxAt(101, view)).toBe(4)
    expect(pxAt(110, view)).toBe(40)
  })

  it('is negative before the start', () => {
    expect(pxAt(95, view)).toBe(-20)
  })

  it('puts the first of each month at its own place, because months differ in length', () => {
    // Days since 1 December: Dec 1, Jan 1, Feb 1, Mar 1, Apr 1 in a 28-day February.
    const firsts = [0, 31, 62, 90, 121]
    expect(firsts.map((day) => pxAt(day, { start: 0, pxPerUnit: 4 }))).toEqual([0, 124, 248, 360, 484])
  })

  it('keeps fractions, so a zoomed view stays exact', () => {
    expect(pxAt(3, { start: 0, pxPerUnit: 2.5 })).toBe(7.5)
  })
})

describe('unitAt', () => {
  it('undoes pxAt', () => {
    for (const at of [100, 101, 117.5, 203, 95]) expect(unitAt(pxAt(at, view), view)).toBeCloseTo(at, 9)
  })

  it('works with a fractional scale', () => {
    const fine = { start: 7, pxPerUnit: 0.37 }
    expect(unitAt(pxAt(250, fine), fine)).toBeCloseTo(250, 9)
  })
})

describe('estimateNameWidth', () => {
  it('gives a CJK character a full em and a latin one less', () => {
    expect(estimateNameWidth('事件', 13)).toBe(26)
    expect(estimateNameWidth('ab', 13)).toBeLessThan(26)
  })

  it('scales with the font size', () => {
    expect(estimateNameWidth('事件', 16)).toBeGreaterThan(estimateNameWidth('事件', 13))
  })

  it('is zero for an empty name', () => {
    expect(estimateNameWidth('')).toBe(0)
  })
})

describe('assignTiers', () => {
  const v: AxisView = { start: 0, pxPerUnit: 4 }

  it('puts a lone item on the first tier', () => {
    expect(assignTiers([{ at: 10, width: 80 }], v)).toEqual([0])
  })

  it('keeps items that are far apart on the same tier', () => {
    expect(assignTiers([{ at: 0, width: 80 }, { at: 100, width: 80 }], v)).toEqual([0, 0])
  })

  it('moves an item that would collide to the next tier', () => {
    expect(assignTiers([{ at: 0, width: 80 }, { at: 5, width: 80 }], v)).toEqual([0, 1])
  })

  it('reuses a lower tier once the item above has ended', () => {
    const tiers = assignTiers([{ at: 0, width: 80 }, { at: 5, width: 80 }, { at: 40, width: 80 }], v)
    expect(tiers).toEqual([0, 1, 0])
  })

  it('returns tiers in the order of the input, not sorted by date', () => {
    expect(assignTiers([{ at: 5, width: 80 }, { at: 0, width: 80 }], v)).toEqual([1, 0])
  })

  it('never lets two items on one tier overlap, with the gap', () => {
    const items = [0, 3, 6, 9, 12, 40, 41, 80].map((at) => ({ at, width: 70 }))
    const gap = 8
    const tiers = assignTiers(items, v, gap)
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        if (tiers[i] !== tiers[j]) continue
        const [a, b] = pxAt(items[i].at, v) <= pxAt(items[j].at, v) ? [i, j] : [j, i]
        expect(pxAt(items[a].at, v) + items[a].width + gap).toBeLessThanOrEqual(pxAt(items[b].at, v))
      }
    }
  })
})

describe('pulsePoints', () => {
  const v: AxisView = { start: 0, pxPerUnit: 4 }

  it('puts the apex exactly at the marker position', () => {
    const points = pulsePoints({ at: 31, height: 20 }, v, 60)
    expect(points[1][0]).toBe(pxAt(31, v))
  })

  it('rises by the height from the baseline', () => {
    const [left, apex, right] = pulsePoints({ at: 10, height: 20 }, v, 60)
    expect(left[1]).toBe(60)
    expect(apex[1]).toBe(40)
    expect(right[1]).toBe(60)
  })

  it('is symmetric around the apex, so its centre is the marker position', () => {
    const [left, apex, right] = pulsePoints({ at: 10, height: 20 }, v, 60, 9)
    expect(apex[0] - left[0]).toBe(9)
    expect(right[0] - apex[0]).toBe(9)
  })
})
