import { describe, expect, it } from 'vitest'
import { createRng } from './layout'
import { accumulateRepulsion, buildQuadtree, type Field } from './quadtree'

function randomField(count: number, seed: number): Field {
  const rng = createRng(seed)
  return {
    xs: Float64Array.from({ length: count }, () => (rng() - 0.5) * 2000),
    ys: Float64Array.from({ length: count }, () => (rng() - 0.5) * 2000),
  }
}

/** Exact sum over all bodies, plus the sum of magnitudes that the error is measured against. */
function directRepulsion(field: Field, i: number, strength: number, cutoff: number): [number, number, number] {
  let fx = 0
  let fy = 0
  let scale = 0
  for (let j = 0; j < field.xs.length; j++) {
    if (j === i) continue
    const dx = field.xs[i] - field.xs[j]
    const dy = field.ys[i] - field.ys[j]
    const d = Math.hypot(dx, dy)
    if (d === 0 || d > cutoff) continue
    const f = strength / (d * d)
    fx += (dx / d) * f
    fy += (dy / d) * f
    scale += f
  }
  return [fx, fy, scale]
}

describe('buildQuadtree and accumulateRepulsion', () => {
  it('approximates the direct pairwise sum closely at a small opening angle', () => {
    const field = randomField(300, 7)
    const options = { strength: 25000, cutoff: 1e9, theta: 0.3 }
    const root = buildQuadtree(field, field.xs.length)
    const out = new Float64Array(2 * field.xs.length)
    for (let i = 0; i < field.xs.length; i++) accumulateRepulsion(root, i, field, options, out)
    for (let i = 0; i < field.xs.length; i += 37) {
      const [ex, ey, scale] = directRepulsion(field, i, options.strength, options.cutoff)
      expect(Math.hypot(out[2 * i] - ex, out[2 * i + 1] - ey)).toBeLessThan(scale * 0.02)
    }
  })

  it('ignores bodies beyond the cutoff', () => {
    const field: Field = { xs: Float64Array.from([0, 1000]), ys: Float64Array.from([0, 0]) }
    const root = buildQuadtree(field, 2)
    const out = new Float64Array(4)
    accumulateRepulsion(root, 0, field, { strength: 1000, cutoff: 500, theta: 0.9 }, out)
    expect(out[0]).toBe(0)
    expect(out[1]).toBe(0)
  })

  it('stays finite when bodies share a position', () => {
    const field: Field = { xs: Float64Array.from([5, 5, 5]), ys: Float64Array.from([5, 5, 5]) }
    const root = buildQuadtree(field, 3)
    const out = new Float64Array(6)
    for (let i = 0; i < 3; i++) accumulateRepulsion(root, i, field, { strength: 100, cutoff: 1e9, theta: 0.9 }, out)
    expect(Array.from(out).every((v) => Number.isFinite(v))).toBe(true)
  })
})
