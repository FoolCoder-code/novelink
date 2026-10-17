import { describe, expect, it } from 'vitest'
import type { GraphForces } from '@/api/graph'
import { createRng, layoutAll, relax, settleLayout, type LayoutNode } from './layout'

const SPRING_ONLY: GraphForces = { centerStrength: 0, repelStrength: 0, linkStrength: 1, linkDistance: 100 }
const FULL: GraphForces = { centerStrength: 0.52, repelStrength: 10, linkStrength: 1, linkDistance: 250 }

function dist(a: { x: number; y: number }, b: { x: number; y: number }) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

describe('createRng', () => {
  it('repeats for the same seed and stays in [0, 1)', () => {
    const a = createRng(42)
    const b = createRng(42)
    const values = Array.from({ length: 50 }, () => a())
    const again = Array.from({ length: 50 }, () => b())
    expect(values).toEqual(again)
    expect(values.every((v) => v >= 0 && v < 1)).toBe(true)
  })

  it('differs between seeds', () => {
    expect(createRng(1)()).not.toBe(createRng(2)())
  })
})

describe('relax', () => {
  it('converges a single link to the link distance when only springs act', () => {
    const nodes: LayoutNode[] = [
      { id: 'a', pinned: false, x: 0, y: 0 },
      { id: 'b', pinned: false, x: 30, y: 0 },
    ]
    const out = relax(nodes, [{ source: 'a', target: 'b' }], SPRING_ONLY, 7)
    expect(dist(out.get('a')!, out.get('b')!)).toBeCloseTo(100, 0)
  })

  it('converges every edge of a triangle to the link distance', () => {
    const nodes: LayoutNode[] = [
      { id: 'a', pinned: false, x: 0, y: 0 },
      { id: 'b', pinned: false, x: 10, y: 0 },
      { id: 'c', pinned: false, x: 0, y: 300 },
    ]
    const links = [
      { source: 'a', target: 'b' },
      { source: 'b', target: 'c' },
      { source: 'c', target: 'a' },
    ]
    const out = relax(nodes, links, SPRING_ONLY, 3)
    for (const link of links) {
      expect(dist(out.get(link.source)!, out.get(link.target)!)).toBeCloseTo(100, 0)
    }
  })

  it('pushes unlinked nodes apart when repulsion is on', () => {
    const nodes: LayoutNode[] = [
      { id: 'a', pinned: false, x: 0, y: 0 },
      { id: 'b', pinned: false, x: 1, y: 0 },
    ]
    const out = relax(nodes, [], { ...FULL, centerStrength: 0 }, 5)
    expect(dist(out.get('a')!, out.get('b')!)).toBeGreaterThan(50)
  })

  it('never moves pinned nodes', () => {
    const nodes: LayoutNode[] = [
      { id: 'a', pinned: true, x: 12.5, y: -7 },
      { id: 'b', pinned: false, x: 90, y: 40 },
      { id: 'c', pinned: false, x: -60, y: 10 },
    ]
    const links = [
      { source: 'a', target: 'b' },
      { source: 'b', target: 'c' },
    ]
    const out = relax(nodes, links, FULL, 11)
    expect(out.get('a')).toEqual({ x: 12.5, y: -7 })
    expect(out.get('b')).not.toEqual({ x: 90, y: 40 })
  })

  it('is deterministic for a seed and ignores links to unknown nodes', () => {
    const nodes: LayoutNode[] = [
      { id: 'a', pinned: false, x: 0, y: 0 },
      { id: 'b', pinned: false, x: 0, y: 0 },
    ]
    const links = [
      { source: 'a', target: 'b' },
      { source: 'a', target: 'ghost' },
    ]
    const first = relax(nodes, links, FULL, 9)
    const second = relax(nodes, links, FULL, 9)
    expect(first).toEqual(second)
    expect(first.get('a')!.x).not.toBeNaN()
  })
})

describe('layoutAll', () => {
  it('places every id with finite coordinates and is stable per seed', () => {
    const ids = ['a', 'b', 'c', 'd', 'e']
    const links = [
      { source: 'a', target: 'b' },
      { source: 'b', target: 'c' },
      { source: 'c', target: 'd' },
    ]
    const first = layoutAll(ids, links, FULL, 21)
    expect([...first.keys()].sort()).toEqual(ids)
    for (const p of first.values()) expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true)
    expect(layoutAll(ids, links, FULL, 21)).toEqual(first)
  })
})

describe('settleLayout', () => {
  it('returns nothing when every node already has a position', () => {
    const nodes: LayoutNode[] = [{ id: 'a', pinned: false, x: 0, y: 0 }]
    expect(settleLayout(nodes, [], FULL, 1).size).toBe(0)
  })

  it('places a new node near its positioned neighbor', () => {
    const nodes: LayoutNode[] = [
      { id: 'a', pinned: true, x: 400, y: -200 },
      { id: 'b', pinned: true, x: 800, y: 900 },
      { id: 'c', pinned: false },
    ]
    const changed = settleLayout(nodes, [{ source: 'c', target: 'a' }], FULL, 4)
    const c = changed.get('c')!
    expect(c).toBeDefined()
    expect(dist(c, { x: 400, y: -200 })).toBeLessThan(FULL.linkDistance * 1.5)
  })

  it('leaves pinned nodes out of the result', () => {
    const nodes: LayoutNode[] = [
      { id: 'a', pinned: true, x: 0, y: 0 },
      { id: 'b', pinned: false },
    ]
    const changed = settleLayout(nodes, [{ source: 'a', target: 'b' }], FULL, 8)
    expect(changed.has('a')).toBe(false)
    expect(changed.has('b')).toBe(true)
  })

  it('places an isolated new node near the centre of the placed nodes', () => {
    const nodes: LayoutNode[] = [
      { id: 'a', pinned: true, x: 100, y: 100 },
      { id: 'b', pinned: true, x: -100, y: -100 },
      { id: 'lone', pinned: false },
    ]
    const lone = settleLayout(nodes, [], FULL, 2).get('lone')!
    expect(Number.isFinite(lone.x) && Number.isFinite(lone.y)).toBe(true)
    expect(dist(lone, { x: 0, y: 0 })).toBeLessThan(FULL.linkDistance * 4)
  })
})
