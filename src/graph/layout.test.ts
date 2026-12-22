import { describe, expect, it } from 'vitest'
import { createRng, linkPairs, placeNew, type Point } from './layout'

const far = (p: Point) => Math.hypot(p.x, p.y)

describe('createRng', () => {
  it('repeats for the same seed, differs between seeds and stays in [0, 1)', () => {
    const take = (seed: number) => {
      const rng = createRng(seed)
      return Array.from({ length: 50 }, () => rng())
    }
    expect(take(42)).toEqual(take(42))
    expect(take(1)).not.toEqual(take(2))
    expect(take(42).every((v) => v >= 0 && v < 1)).toBe(true)
  })
})

describe('linkPairs', () => {
  it('joins two entries once, whatever the number and direction of their relations', () => {
    const links = [['a', 'b'], ['b', 'a'], ['a', 'b'], ['b', 'c'], ['c', 'c'], ['a', 'gone']].map(([source, target]) => ({ source, target }))
    expect([...linkPairs(['a', 'b', 'c'], links)]).toEqual([0, 1, 1, 2])
  })
})

describe('placeNew', () => {
  const known = new Map([['a', { x: 400, y: -200 }], ['b', { x: -800, y: 900 }]])

  it('places only nodes that have no position', () => {
    expect(placeNew(['a', 'b'], [], known, 1).size).toBe(0)
    expect([...placeNew(['a', 'b', 'c'], [], known, 1).keys()]).toEqual(['c'])
  })

  it('starts a node next to its neighbour, and between two of them', () => {
    const c = placeNew(['a', 'b', 'c'], [{ source: 'c', target: 'a' }], known, 4).get('c')!
    expect(Math.hypot(c.x - 400, c.y + 200)).toBeLessThan(60)
    const d = placeNew(['a', 'b', 'd'], [{ source: 'd', target: 'a' }, { source: 'b', target: 'd' }], known, 4).get('d')!
    expect(Math.hypot(d.x + 200, d.y - 350)).toBeLessThan(60)
  })

  it('starts a node with no neighbour outside the graph that is there', () => {
    const lone = placeNew(['a', 'b', 'lone'], [], known, 2).get('lone')!
    expect(far(lone)).toBeGreaterThanOrEqual(far({ x: 800, y: 900 }))
    expect(far(lone)).toBeLessThan(far({ x: 800, y: 900 }) + 60)
  })

  it('starts a new graph as an even disc, the same for the same seed', () => {
    const ids = Array.from({ length: 400 }, (_, i) => `n${i}`)
    const out = placeNew(ids, [], new Map(), 3)
    const radius = Math.sqrt((400 * 60 * 60) / Math.PI)
    const inside = [...out.values()].filter((p) => far(p) < radius / Math.SQRT2).length
    expect(Math.max(...[...out.values()].map(far))).toBeLessThanOrEqual(radius)
    expect(inside).toBeGreaterThan(160)
    expect(inside).toBeLessThan(240)
    expect([...placeNew(ids, [], new Map(), 3)]).toEqual([...out])
  })
})
