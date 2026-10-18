import { describe, expect, it } from 'vitest'
import { clampPx, LIMITS, screenSizes } from './scale'

const display = { nodeSize: 1, linkWidth: 1 }

describe('screenSizes', () => {
  it('keeps the base sizes at zoom 1', () => {
    expect(screenSizes(1, display)).toEqual({
      radius: 22,
      labelPx: 12,
      edgeWidth: 1.5,
      nodeStroke: 2,
      edgeLabelPx: 11,
      arrowSize: 9,
    })
  })

  it('grows every size with the zoom', () => {
    expect(screenSizes(2, display)).toEqual({
      radius: 44,
      labelPx: 24,
      edgeWidth: 3,
      nodeStroke: 4,
      edgeLabelPx: 22,
      arrowSize: 18,
    })
  })

  it('scales the edge label and arrowhead, held inside their limits', () => {
    expect(screenSizes(0.5, display)).toMatchObject({ edgeLabelPx: 7, arrowSize: 4.5 })
    expect(screenSizes(0.1, display)).toMatchObject({ edgeLabelPx: LIMITS.edgeLabel.min, arrowSize: LIMITS.arrow.min })
    expect(screenSizes(4, display)).toMatchObject({ edgeLabelPx: LIMITS.edgeLabel.max, arrowSize: LIMITS.arrow.max })
  })

  it('sizes the arrowhead from the display line width', () => {
    expect(screenSizes(1, { nodeSize: 1, linkWidth: 2 }).arrowSize).toBe(12)
  })

  it('applies the display multipliers before the zoom', () => {
    const sizes = screenSizes(1, { nodeSize: 2, linkWidth: 2 })
    expect(sizes.radius).toBe(44)
    expect(sizes.edgeWidth).toBe(3)
  })

  it('holds the label size between 8 and 28 pixels', () => {
    expect(screenSizes(0.2, display).labelPx).toBe(LIMITS.label.min)
    expect(screenSizes(4, display).labelPx).toBe(LIMITS.label.max)
  })

  it('holds the line widths between 0.5 and 6 pixels', () => {
    expect(screenSizes(0.1, display).edgeWidth).toBe(LIMITS.stroke.min)
    expect(screenSizes(10, display).edgeWidth).toBe(LIMITS.stroke.max)
    expect(screenSizes(0.1, display).nodeStroke).toBe(LIMITS.stroke.min)
  })

  it('caps the node radius at 60 pixels', () => {
    expect(screenSizes(4, display).radius).toBe(LIMITS.radius.max)
  })
})

describe('clampPx', () => {
  it('returns the value inside the limits and the nearest limit outside them', () => {
    expect(clampPx(10, { min: 8, max: 28 })).toBe(10)
    expect(clampPx(1, { min: 8, max: 28 })).toBe(8)
    expect(clampPx(99, { min: 8, max: 28 })).toBe(28)
  })
})
