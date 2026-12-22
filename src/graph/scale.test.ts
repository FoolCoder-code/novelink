import { describe, expect, it } from 'vitest'
import { arrowFade, clampPx, degreeMap, degreeScale, LIMITS, nodeRadius, screenSizes } from './scale'

const display = { nodeSize: 1, linkWidth: 1 }

describe('screenSizes', () => {
  it('keeps the base sizes at zoom 1', () => {
    expect(screenSizes(1, display)).toEqual({ radius: 14, labelPx: 12, edgeWidth: 1.25, nodeStroke: 2, edgeLabelPx: 11, arrowSize: 8.5 })
  })

  it('doubles every size at four times the zoom', () => {
    expect(screenSizes(4, display)).toEqual({ radius: 28, labelPx: 24, edgeWidth: 2.5, nodeStroke: 4, edgeLabelPx: 22, arrowSize: 17 })
  })

  it('applies the display multipliers before the zoom', () => {
    expect(screenSizes(1, { nodeSize: 2, linkWidth: 2 })).toMatchObject({ radius: 28, edgeWidth: 2.5, arrowSize: 11 })
  })

  it('holds every size inside its limits at both ends of the zoom range', () => {
    expect(screenSizes(1 / 128, display)).toMatchObject({ radius: LIMITS.radius.min, labelPx: LIMITS.label.min, edgeWidth: LIMITS.stroke.min, edgeLabelPx: LIMITS.edgeLabel.min, arrowSize: LIMITS.arrow.min })
    expect(screenSizes(8, { nodeSize: 2, linkWidth: 3 })).toMatchObject({ radius: LIMITS.radius.max, labelPx: LIMITS.label.max, edgeWidth: LIMITS.stroke.max, edgeLabelPx: LIMITS.edgeLabel.max, arrowSize: LIMITS.arrow.max })
  })
})

describe('arrowFade', () => {
  it('runs from 0 at 30% zoom to 1 at 80%', () => {
    expect([0.1, 0.3, 0.8, 4].map(arrowFade)).toEqual([0, 0, 1, 1])
    expect(arrowFade(0.55)).toBeCloseTo(0.5)
  })
})

describe('clampPx', () => {
  it('returns the value inside the limits and the nearest limit outside them', () => {
    expect(clampPx(10, { min: 8, max: 28 })).toBe(10)
    expect(clampPx(1, { min: 8, max: 28 })).toBe(8)
    expect(clampPx(99, { min: 8, max: 28 })).toBe(28)
  })
})

describe('degreeScale', () => {
  it('leaves nodes with up to three links at the base size', () => {
    for (const degree of [0, 1, 2, 3]) expect(degreeScale(degree)).toBe(1)
  })

  it('grows a quarter per doubling after that, and stops at twice the base', () => {
    expect(degreeScale(7)).toBeCloseTo(1.25, 10)
    expect(degreeScale(15)).toBeCloseTo(1.5, 10)
    expect(degreeScale(31)).toBeCloseTo(1.75, 10)
    expect(degreeScale(63)).toBe(2)
    expect(degreeScale(5000)).toBe(2)
  })

  it('never shrinks as links are added', () => {
    let last = 0
    for (let d = 0; d < 200; d++) {
      expect(degreeScale(d)).toBeGreaterThanOrEqual(last)
      last = degreeScale(d)
    }
  })
})

describe('degreeMap and nodeRadius', () => {
  it('counts the links at each end, a self link once', () => {
    const degrees = degreeMap([
      { sourceId: 'a', targetId: 'b' },
      { sourceId: 'a', targetId: 'c' },
      { sourceId: 'd', targetId: 'd' },
    ])
    expect([degrees.get('a'), degrees.get('b'), degrees.get('d'), degrees.get('x')]).toEqual([2, 1, 1, undefined])
  })

  it('grows the radius with the links but keeps it inside the pixel limits', () => {
    expect(nodeRadius(22, 1)).toBe(22)
    expect(nodeRadius(22, 63)).toBe(44)
    expect(nodeRadius(40, 63)).toBe(LIMITS.radius.max)
  })
})
