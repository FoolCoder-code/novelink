import { describe, expect, it } from 'vitest'
import { createRng } from './layout'
import { Quadtree } from './quadtree'

/** The push on every body: by the tree, and by adding up all pairs. */
function both(xs: Float64Array, ys: Float64Array, theta: number, minDistance = 0) {
  const n = xs.length
  const tree = new Quadtree(xs, ys)
  tree.build()
  const vxs = new Float64Array(n)
  const vys = new Float64Array(n)
  for (let i = 0; i < n; i++) tree.repel(i, { strength: 1000, minDistance, theta }, vxs, vys)
  const exact = Array.from({ length: n }, (_, i) => {
    let [x, y, size] = [0, 0, 0]
    for (let j = 0; j < n; j++) {
      const dx = xs[i] - xs[j]
      const dy = ys[i] - ys[j]
      const d2 = dx * dx + dy * dy
      if (i === j || d2 === 0) continue
      x += (dx * 1000) / d2
      y += (dy * 1000) / d2
      size += 1000 / Math.sqrt(d2)
    }
    return { x, y, size }
  })
  return { vxs, vys, exact }
}

const scattered = (n: number, seed: number) => {
  const rng = createRng(seed)
  return Float64Array.from({ length: n }, () => (rng() - 0.5) * 2000)
}

describe('Quadtree', () => {
  it('comes close to the sum over all pairs', () => {
    const { vxs, vys, exact } = both(scattered(300, 7), scattered(300, 8), 0.3)
    exact.forEach(({ x, y, size }, i) => expect(Math.hypot(vxs[i] - x, vys[i] - y)).toBeLessThan(size * 0.02))
  })

  it('pushes with strength over distance, away from the other body', () => {
    const { vxs, vys } = both(Float64Array.from([0, 100]), Float64Array.from([0, 0]), 0.9)
    expect([...vxs]).toEqual([-10, 10])
    expect([...vys]).toEqual([0, 0])
  })

  it('does not grow the push without end when two bodies nearly touch', () => {
    const { vxs } = both(Float64Array.from([0, 0.001]), Float64Array.from([0, 0]), 0.9, 30)
    expect(Math.abs(vxs[0])).toBeLessThan(1000 / 30 + 1)
  })

  it('takes bodies in the same spot, one body, and none', () => {
    for (const n of [3, 1, 0]) {
      const { vxs } = both(new Float64Array(n).fill(5), new Float64Array(n).fill(5), 0.9)
      expect([...vxs]).toEqual(new Array(n).fill(0))
    }
  })

  it('reads the positions anew at each build', () => {
    const xs = Float64Array.from([0, 100])
    const tree = new Quadtree(xs, new Float64Array(2))
    tree.build()
    xs[1] = -100
    tree.build()
    const vxs = new Float64Array(2)
    tree.repel(0, { strength: 1000, minDistance: 0, theta: 0.9 }, vxs, new Float64Array(2))
    expect(vxs[0]).toBe(10)
  })
})
