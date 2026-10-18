import { describe, expect, it } from 'vitest'
import type { GraphForces } from '@/api/graph'
import { createRng, type LayoutLink } from './layout'
import { SIM_MAX_FRAMES, Simulation, type SimNode } from './physics'

const FULL: GraphForces = { centerStrength: 0.52, repelStrength: 10, linkStrength: 1, linkDistance: 250 }
/** Without centre pull, only links and repulsion move nodes. Isolates propagation. */
const NO_CENTER: GraphForces = { ...FULL, centerStrength: 0 }

function settled(nodes: SimNode[], links: LayoutLink[], forces: GraphForces): Simulation {
  const sim = new Simulation(nodes, links, forces)
  sim.advance(2000)
  return sim
}

function displacement(sim: Simulation, id: string, from: { x: number; y: number }) {
  const at = sim.position(id)!
  return Math.hypot(at.x - from.x, at.y - from.y)
}

/** A chain a-b plus a separate node c far away, already at rest. */
function chainAndStranger(forces: GraphForces) {
  const nodes: SimNode[] = [
    { id: 'a', x: 0, y: 0, pinned: false },
    { id: 'b', x: 250, y: 0, pinned: false },
    { id: 'c', x: 0, y: 400, pinned: false },
  ]
  const links: LayoutLink[] = [{ source: 'a', target: 'b' }]
  return settled(nodes, links, forces)
}

describe('Simulation drag propagation', () => {
  it('pulls a connected neighbor along with the dragged node', () => {
    const sim = chainAndStranger(FULL)
    const before = sim.position('b')!
    sim.drag('a', -300, 0)
    sim.advance(60)
    expect(displacement(sim, 'b', before)).toBeGreaterThan(100)
  })

  it('barely moves a node with no links when a neighbor is dragged', () => {
    const sim = chainAndStranger(NO_CENTER)
    const strangerBefore = sim.position('c')!
    const neighborBefore = sim.position('b')!
    sim.drag('a', -300, 0)
    sim.advance(60)
    expect(displacement(sim, 'c', strangerBefore)).toBeLessThan(displacement(sim, 'b', neighborBefore) * 0.1)
  })

  it('moves the neighbor less when link strength is zero', () => {
    const strong = chainAndStranger(FULL)
    const weak = chainAndStranger({ ...FULL, linkStrength: 0 })
    const strongFrom = strong.position('b')!
    const weakFrom = weak.position('b')!
    strong.drag('a', -300, 0)
    weak.drag('a', -300, 0)
    strong.advance(60)
    weak.advance(60)
    expect(displacement(strong, 'b', strongFrom)).toBeGreaterThan(displacement(weak, 'b', weakFrom) * 2)
  })

  it('places the dragged node exactly at the pointer', () => {
    const sim = chainAndStranger(FULL)
    sim.drag('a', 123, -45)
    sim.advance(10)
    expect(sim.position('a')).toEqual({ x: 123, y: -45 })
  })
})

describe('Simulation release of a dragged node', () => {
  it('keeps moving an isolated node after release', () => {
    const sim = chainAndStranger(FULL)
    sim.drag('c', 0, 900)
    sim.advance(10)
    sim.release()
    const released = sim.position('c')!
    sim.advance(60)
    expect(displacement(sim, 'c', released)).toBeGreaterThan(1)
  })

  it('lets an isolated node released next to another push that node', () => {
    const nodes: SimNode[] = [
      { id: 'x', x: 0, y: 0, pinned: false },
      { id: 'y', x: 0, y: 400, pinned: false },
    ]
    const sim = settled(nodes, [], NO_CENTER)
    const neighborBefore = sim.position('x')!
    sim.drag('y', 0, 60)
    sim.advance(10)
    sim.release()
    sim.advance(60)
    expect(displacement(sim, 'x', neighborBefore)).toBeGreaterThan(1)
  })

  it('reports an isolated node as unpinned after release', () => {
    const sim = chainAndStranger(FULL)
    sim.drag('c', 0, 900)
    sim.release()
    expect(sim.isPinned('c')).toBe(false)
  })

  it('keeps a linked node pinned after release', () => {
    const sim = chainAndStranger(FULL)
    sim.drag('a', -300, 0)
    sim.release()
    expect(sim.isPinned('a')).toBe(true)
  })
})

describe('Simulation pins and finiteness', () => {
  it('never moves a pinned node', () => {
    const nodes: SimNode[] = [
      { id: 'a', x: 0, y: 0, pinned: false },
      { id: 'p', x: 250, y: 0, pinned: true },
    ]
    const sim = settled(nodes, [{ source: 'a', target: 'p' }], FULL)
    sim.drag('a', -400, 90)
    sim.advance(80)
    expect(sim.position('p')).toEqual({ x: 250, y: 0 })
    expect(sim.movedPoints().map((point) => point.id)).not.toContain('p')
  })

  it('keeps every position finite under a large drag', () => {
    const sim = chainAndStranger(FULL)
    sim.drag('a', 1e6, -1e6)
    sim.advance(120)
    for (const point of sim.movedPoints()) {
      expect(Number.isFinite(point.x)).toBe(true)
      expect(Number.isFinite(point.y)).toBe(true)
    }
  })
})

describe('Simulation settling', () => {
  it('cools and comes to rest after release within the frame cap', () => {
    const sim = chainAndStranger(FULL)
    sim.drag('a', -300, 0)
    sim.advance(30)
    sim.release()
    const releasedEnergy = sim.energy()
    let frames = 0
    while (sim.step() && frames < SIM_MAX_FRAMES * 2) frames++
    expect(sim.isActive()).toBe(false)
    expect(frames).toBeLessThanOrEqual(SIM_MAX_FRAMES)
    expect(sim.energy()).toBeLessThan(releasedEnergy)
  })

  it('stays active while the pointer holds the node', () => {
    const sim = chainAndStranger(FULL)
    sim.drag('a', -300, 0)
    expect(sim.advance(SIM_MAX_FRAMES * 3)).toBe(true)
    expect(sim.isDragging()).toBe(true)
  })

  it('gives the same positions for one batch call as for single steps', () => {
    const batch = chainAndStranger(FULL)
    const single = chainAndStranger(FULL)
    batch.drag('a', -300, 0)
    single.drag('a', -300, 0)
    batch.advance(40)
    for (let f = 0; f < 40; f++) single.step()
    expect(batch.movedPoints()).toEqual(single.movedPoints())
  })

  it('rests immediately when nothing is moving', () => {
    const sim = new Simulation([{ id: 'a', x: 0, y: 0, pinned: true }], [], FULL)
    expect(sim.step()).toBe(false)
  })
})

describe('Simulation performance', () => {
  it('keeps a 1500 node frame under 33 ms', () => {
    const rng = createRng(11)
    const count = 1500
    const nodes: SimNode[] = Array.from({ length: count }, (_, i) => ({
      id: `n${i}`,
      x: (rng() - 0.5) * 3000,
      y: (rng() - 0.5) * 3000,
      pinned: false,
    }))
    const links: LayoutLink[] = Array.from({ length: count * 2 }, () => ({
      source: `n${Math.floor(rng() * count)}`,
      target: `n${Math.floor(rng() * count)}`,
    }))
    const sim = new Simulation(nodes, links, FULL)
    sim.drag('n0', 0, 0)
    sim.step()
    const frames = 30
    const start = performance.now()
    for (let f = 0; f < frames; f++) sim.step()
    const perFrame = (performance.now() - start) / frames
    console.log(`physics 1500 nodes: ${perFrame.toFixed(2)} ms per frame`)
    expect(perFrame).toBeLessThan(33)
  })
})
