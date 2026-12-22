import { describe, expect, it } from 'vitest'
import type { GraphForces } from '@/api/graph'
import { createRng, linkPairs, placeNew, type LayoutLink } from './layout'
import { NODE_ROOM, Simulation, WARM } from './physics'

const FORCES: GraphForces = { centerStrength: 0.52, repelStrength: 10, linkStrength: 1, linkDistance: 250 }

const at = (sim: Simulation, i: number) => {
  const p = sim.positions()
  return { x: p[2 * i], y: p[2 * i + 1] }
}
const gap = (sim: Simulation, a: number, b: number) => Math.hypot(at(sim, a).x - at(sim, b).x, at(sim, a).y - at(sim, b).y)

/** Steps until it rests. Fails instead of running for ever. */
function rest(sim: Simulation): number {
  let steps = 1
  while (sim.step()) if (++steps > 2000) throw new Error('does not rest')
  return steps
}

function laidOut(ids: string[], links: LayoutLink[], forces = FORCES) {
  const start = placeNew(ids, links, new Map(), 1)
  const sim = new Simulation(ids.flatMap((id) => [start.get(id)!.x, start.get(id)!.y]), linkPairs(ids, links), forces)
  return { sim, steps: rest(sim) }
}

const names = (n: number, prefix = 'n') => Array.from({ length: n }, (_, i) => `${prefix}${i}`)

function closest(sim: Simulation): number {
  let min = Infinity
  for (let i = 0; i < sim.count; i++) for (let j = i + 1; j < sim.count; j++) min = Math.min(min, gap(sim, i, j))
  return min
}

describe('a new layout', () => {
  it('comes to rest within 300 steps and gives the same result every time', () => {
    const links = names(39).map((_, i) => ({ source: `n${i}`, target: `n${i + 1}` }))
    const first = laidOut(names(40), links)
    expect(first.steps).toBeLessThanOrEqual(301)
    expect([...laidOut(names(40), links).sim.positions()]).toEqual([...first.sim.positions()])
  })

  it('leaves no two nodes on top of each other in a dense graph', () => {
    const rng = createRng(3)
    const links = Array.from({ length: 1200 }, () => ({ source: `n${Math.floor(rng() * 400)}`, target: `n${Math.floor(rng() * 400)}` }))
    expect(closest(laidOut(names(400), links).sim)).toBeGreaterThan(NODE_ROOM)
  })

  it('spreads the neighbours of a hub around it on every side', () => {
    const { sim } = laidOut(names(78), names(77).map((_, i) => ({ source: 'n0', target: `n${i + 1}` })))
    const hub = at(sim, 0)
    const quarters = new Set(names(77).map((_, i) => `${at(sim, i + 1).x > hub.x}${at(sim, i + 1).y > hub.y}`))
    expect(quarters.size).toBe(4)
    expect(closest(sim)).toBeGreaterThan(NODE_ROOM)
  })

  it('puts entries with no relations around the connected ones', () => {
    const ids = [...names(20), ...names(60, 'l')]
    const { sim } = laidOut(ids, names(19).map((_, i) => ({ source: 'n0', target: `n${i + 1}` })))
    const mean = (from: number, to: number) => {
      let sum = 0
      for (let i = from; i < to; i++) sum += Math.hypot(at(sim, i).x, at(sim, i).y)
      return sum / (to - from)
    }
    expect(mean(20, 80)).toBeGreaterThan(mean(0, 20))
  })

  it('takes nodes in the same spot, one node, and none', () => {
    const stacked = new Simulation(new Array(20).fill(7), [0, 1], FORCES)
    rest(stacked)
    expect(closest(stacked)).toBeGreaterThan(NODE_ROOM)
    expect(new Simulation([0, 0], [], FORCES).step()).toBe(false)
    expect(new Simulation([], [], FORCES).step()).toBe(false)
  })
})

describe('forces', () => {
  const pair = (forces: Partial<GraphForces>) => {
    const sim = new Simulation([0, 0, 100, 0], [0, 1], { ...FORCES, ...forces })
    rest(sim)
    return gap(sim, 0, 1)
  }

  it('each slider does what it says', () => {
    expect(pair({ linkDistance: 500 })).toBeGreaterThan(pair({ linkDistance: 250 }) + 100)
    expect(pair({ repelStrength: 20 })).toBeGreaterThan(pair({ repelStrength: 5 }))
    expect(pair({ centerStrength: 1 })).toBeLessThan(pair({ centerStrength: 0 }))
    expect(pair({ linkStrength: 0, centerStrength: 0 })).toBeGreaterThan(pair({ linkStrength: 1, centerStrength: 0 }))
  })

  it('takes stored values from before the sliders got shorter as their highest', () => {
    expect(pair({ repelStrength: 100 })).toBe(pair({ repelStrength: 20 }))
    expect(pair({ linkStrength: 2 })).toBe(pair({ linkStrength: 1 }))
  })

  it('moves a resting graph again when they change', () => {
    const sim = new Simulation([0, 0, 100, 0], [0, 1], FORCES)
    rest(sim)
    const before = gap(sim, 0, 1)
    sim.setForces({ ...FORCES, linkDistance: 500 })
    sim.heat(WARM)
    rest(sim)
    expect(gap(sim, 0, 1)).toBeGreaterThan(before + 100)
  })
})

describe('dragging', () => {
  const chain = () => {
    const sim = new Simulation([0, 0, 250, 0, 0, 2000], [0, 1], FORCES)
    rest(sim)
    return sim
  }

  it('keeps the node under the pointer, pulls its neighbour along and never rests meanwhile', () => {
    const sim = chain()
    sim.drag(0, -3000, 500)
    for (let i = 0; i < 600; i++) expect(sim.step()).toBe(true)
    expect(at(sim, 0)).toEqual({ x: -3000, y: 500 })
    expect(gap(sim, 0, 1)).toBeLessThan(1000)
  })

  it('frees the node on release and rests, sooner with `quick`', () => {
    const after = (quick: boolean) => {
      const sim = chain()
      sim.drag(0, -3000, 500)
      for (let i = 0; i < 30; i++) sim.step()
      sim.release(quick)
      const steps = rest(sim)
      expect(at(sim, 0).x).toBeGreaterThan(-3000)
      return steps
    }
    expect(after(true)).toBeLessThanOrEqual(125)
    expect(after(false)).toBeGreaterThan(after(true))
  })

  it('stays finite when the pointer goes very far', () => {
    const sim = chain()
    sim.drag(0, 1e6, -1e6)
    for (let i = 0; i < 100; i++) sim.step()
    sim.release()
    rest(sim)
    expect([...sim.positions()].every(Number.isFinite)).toBe(true)
  })
})

describe('held nodes', () => {
  it('stay exactly where they are while the others find their place around them', () => {
    const sim = new Simulation([0.1, 0.2, 250, 0, 5, 5], [0, 1, 0, 2], FORCES, WARM, [1, 1, 0])
    rest(sim)
    expect([at(sim, 0), at(sim, 1)]).toEqual([{ x: 0.1, y: 0.2 }, { x: 250, y: 0 }])
    expect(gap(sim, 0, 2)).toBeGreaterThan(NODE_ROOM)
  })
})
