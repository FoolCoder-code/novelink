import type { GraphForces } from '@/api/graph'

export interface Point {
  x: number
  y: number
}

/** A pinned node keeps its position. Its neighbors still pull and push on it. */
export interface LayoutNode extends Partial<Point> {
  id: string
  pinned: boolean
}

export interface LayoutLink {
  source: string
  target: string
}

const ITERATIONS = 300
const LOCAL_ITERATIONS = 80
const REPEL_SCALE = 2500
const SPRING_RATE = 0.08
const CENTER_RATE = 0.02
const MAX_STEP = 40
/** Repulsion beyond this many link lengths is too small to matter. */
const REPEL_RANGE_LINKS = 3
const SPAWN_LINKS = 0.5

/** mulberry32: a small seeded generator returning values in [0, 1). Same seed, same layout. */
export function createRng(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Relaxes unpinned nodes toward the link distance. Pinned nodes stay put but still exert force. */
export function relax(
  nodes: LayoutNode[],
  links: LayoutLink[],
  forces: GraphForces,
  seed: number,
  iterations = ITERATIONS,
): Map<string, Point> {
  const rng = createRng(seed)
  const pos = new Map<string, Point>()
  for (const node of nodes) pos.set(node.id, { x: node.x ?? 0, y: node.y ?? 0 })
  const movable = nodes.filter((node) => !node.pinned).map((node) => node.id)
  const validLinks = links.filter((link) => link.source !== link.target && pos.has(link.source) && pos.has(link.target))
  const cutoff = Math.max(forces.linkDistance * REPEL_RANGE_LINKS, 1)

  for (let step = 0; step < iterations; step++) {
    const alpha = 1 - step / iterations
    const disp = new Map<string, Point>()
    for (const id of movable) disp.set(id, { x: 0, y: 0 })
    addRepulsion(pos, disp, forces.repelStrength, cutoff, rng)
    addSprings(pos, disp, validLinks, forces)
    for (const id of movable) {
      const d = disp.get(id)!
      const p = pos.get(id)!
      p.x -= p.x * CENTER_RATE * forces.centerStrength
      p.y -= p.y * CENTER_RATE * forces.centerStrength
      const length = Math.hypot(d.x, d.y) * alpha
      const scale = length > MAX_STEP ? MAX_STEP / length : alpha
      p.x += d.x * scale
      p.y += d.y * scale
    }
  }
  return pos
}

function addRepulsion(
  pos: Map<string, Point>,
  disp: Map<string, Point>,
  strength: number,
  cutoff: number,
  rng: () => number,
) {
  if (strength <= 0) return
  const cells = new Map<string, string[]>()
  for (const [id, p] of pos) {
    const key = `${Math.floor(p.x / cutoff)}:${Math.floor(p.y / cutoff)}`
    const bucket = cells.get(key)
    if (bucket) bucket.push(id)
    else cells.set(key, [id])
  }
  for (const [id, p] of pos) {
    const cx = Math.floor(p.x / cutoff)
    const cy = Math.floor(p.y / cutoff)
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const otherId of cells.get(`${cx + dx}:${cy + dy}`) ?? []) {
          if (otherId <= id) continue
          const q = pos.get(otherId)!
          let ox = p.x - q.x
          let oy = p.y - q.y
          let d = Math.hypot(ox, oy)
          if (d === 0) {
            ox = rng() - 0.5
            oy = rng() - 0.5
            d = Math.hypot(ox, oy) || 1
          }
          if (d > cutoff) continue
          const f = (strength * REPEL_SCALE) / (d * d)
          const fx = (ox / d) * f
          const fy = (oy / d) * f
          const a = disp.get(id)
          if (a) {
            a.x += fx
            a.y += fy
          }
          const b = disp.get(otherId)
          if (b) {
            b.x -= fx
            b.y -= fy
          }
        }
      }
    }
  }
}

function addSprings(pos: Map<string, Point>, disp: Map<string, Point>, links: LayoutLink[], forces: GraphForces) {
  const k = SPRING_RATE * forces.linkStrength
  for (const link of links) {
    const a = pos.get(link.source)!
    const b = pos.get(link.target)!
    const d = Math.hypot(b.x - a.x, b.y - a.y) || 1
    const pull = ((d - forces.linkDistance) * k) / d / 2
    const dx = (b.x - a.x) * pull
    const dy = (b.y - a.y) * pull
    const da = disp.get(link.source)
    if (da) {
      da.x += dx
      da.y += dy
    }
    const db = disp.get(link.target)
    if (db) {
      db.x -= dx
      db.y -= dy
    }
  }
}

/** Full layout from scratch. Ignores pins, because Re-layout clears them. */
export function layoutAll(ids: string[], links: LayoutLink[], forces: GraphForces, seed: number): Map<string, Point> {
  const rng = createRng(seed)
  const radius = Math.sqrt(Math.max(ids.length, 1)) * forces.linkDistance * 0.5
  const nodes = ids.map((id) => {
    const angle = rng() * Math.PI * 2
    const r = radius * Math.sqrt(rng())
    return { id, pinned: false, x: Math.cos(angle) * r, y: Math.sin(angle) * r }
  })
  return relax(nodes, links, forces, seed ^ 0x9e3779b9)
}

/**
 * Places nodes that have no position near their positioned neighbors, then relaxes only the
 * new nodes and their unpinned neighbors. Returns the positions that were placed or moved.
 */
export function settleLayout(
  nodes: LayoutNode[],
  links: LayoutLink[],
  forces: GraphForces,
  seed: number,
): Map<string, Point> {
  const rng = createRng(seed)
  const work = new Map(nodes.map((node) => [node.id, { ...node }]))
  const fresh = nodes.filter((node) => node.x === undefined || node.y === undefined).map((node) => node.id)
  if (fresh.length === 0) return new Map()

  const freshSet = new Set(fresh)
  const neighbors = neighborMap(links)
  const spawn = forces.linkDistance * SPAWN_LINKS
  const center = averageOfPlaced(nodes)
  for (const id of fresh) {
    const node = work.get(id)!
    const placed = [...(neighbors.get(id) ?? [])]
      .map((other) => work.get(other))
      .filter((other): other is LayoutNode & Point => !!other && !freshSet.has(other.id) && other.x !== undefined && other.y !== undefined)
    const anchor =
      placed.length > 0
        ? averageOf(placed)
        : { x: center.x + (rng() - 0.5) * spawn * 4, y: center.y + (rng() - 0.5) * spawn * 4 }
    const angle = rng() * Math.PI * 2
    const dist = spawn * (0.5 + rng())
    node.x = anchor.x + Math.cos(angle) * dist
    node.y = anchor.y + Math.sin(angle) * dist
  }

  const active = new Set(fresh)
  for (const id of fresh) for (const other of neighbors.get(id) ?? []) active.add(other)
  const subset = [...work.values()].map((node) => ({ ...node, pinned: !active.has(node.id) || (node.pinned && !freshSet.has(node.id)) }))
  const relaxed = relax(subset, links, forces, seed ^ 0x85ebca6b, LOCAL_ITERATIONS)

  const changed = new Map<string, Point>()
  for (const id of active) {
    const node = work.get(id)!
    if (!node.pinned || freshSet.has(id)) changed.set(id, relaxed.get(id)!)
  }
  return changed
}

function neighborMap(links: LayoutLink[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>()
  const add = (from: string, to: string) => {
    if (from === to) return
    const set = map.get(from)
    if (set) set.add(to)
    else map.set(from, new Set([to]))
  }
  for (const link of links) {
    add(link.source, link.target)
    add(link.target, link.source)
  }
  return map
}

function averageOf(points: Point[]): Point {
  const sum = points.reduce((acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }), { x: 0, y: 0 })
  return { x: sum.x / points.length, y: sum.y / points.length }
}

function averageOfPlaced(nodes: LayoutNode[]): Point {
  const placed = nodes.filter((n): n is LayoutNode & Point => n.x !== undefined && n.y !== undefined)
  return placed.length > 0 ? averageOf(placed) : { x: 0, y: 0 }
}
