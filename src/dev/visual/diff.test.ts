import { describe, expect, it } from 'vitest'
import { diffImages, sideBySide } from './diff.ts'
import { createImage } from './png.ts'

describe('diffImages', () => {
  it('scores identical images as zero', () => {
    const a = createImage(4, 4, [200, 100, 50, 255])
    const result = diffImages(a, createImage(4, 4, [200, 100, 50, 255]))
    expect(result.score).toBe(0)
    expect(result.meanAbs).toBe(0)
    expect(result.sizeMismatch).toBe(false)
  })

  it('counts only pixels beyond the threshold', () => {
    const a = createImage(10, 10, [0, 0, 0, 255])
    const b = createImage(10, 10, [0, 0, 0, 255])
    b.data.set([0, 0, 0, 255], 0)
    b.data.set([100, 0, 0, 255], 4)
    b.data.set([10, 0, 0, 255], 8)
    const result = diffImages(a, b)
    expect(result.score).toBeCloseTo(1, 5)
    expect(result.heat.width).toBe(10)
  })

  it('treats pixels outside the smaller image as differing', () => {
    const result = diffImages(createImage(2, 2), createImage(1, 1))
    expect(result.sizeMismatch).toBe(true)
    expect(result.score).toBeCloseTo(75, 5)
    expect(result.heat.width).toBe(2)
  })
})

describe('sideBySide', () => {
  it('places the right image after a gap', () => {
    const out = sideBySide(createImage(3, 2, [1, 1, 1, 255]), createImage(2, 4, [2, 2, 2, 255]))
    expect(out.width).toBe(3 + 16 + 2)
    expect(out.height).toBe(4)
    expect(out.data[(0 * out.width + 3 + 16) * 4]).toBe(2)
    expect(out.data[(0 * out.width) * 4]).toBe(1)
  })
})
