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
const CELL_OFFSET = 1 << 20
const CELL_STRIDE = 1 << 21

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
  const n = nodes.length
  const index = new Map(nodes.map((node, i) => [node.id, i]))
  const xs = Float64Array.from(nodes, (node) => node.x ?? 0)
  const ys = Float64Array.from(nodes, (node) => node.y ?? 0)
  const fixed = Uint8Array.from(nodes, (node) => (node.pinned ? 1 : 0))
  const pairs: number[] = []
  for (const link of links) {
    const a = index.get(link.source)
    const b = index.get(link.target)
    if (a !== undefined && b !== undefined && a !== b) pairs.push(a, b)
  }
  const dxs = new Float64Array(n)
  const dys = new Float64Array(n)
  const cutoff = Math.max(forces.linkDistance * REPEL_RANGE_LINKS, 1)
  const k = SPRING_RATE * forces.linkStrength

  for (let step = 0; step < iterations; step++) {
    const alpha = 1 - step / iterations
    dxs.fill(0)
    dys.fill(0)
    addRepulsion(xs, ys, dxs, dys, fixed, forces.repelStrength, cutoff, rng)
    addSprings(xs, ys, dxs, dys, fixed, pairs, forces.linkDistance, k)
    for (let i = 0; i < n; i++) {
      if (fixed[i]) continue
      xs[i] -= xs[i] * CENTER_RATE * forces.centerStrength
      ys[i] -= ys[i] * CENTER_RATE * forces.centerStrength
      const length = Math.sqrt(dxs[i] * dxs[i] + dys[i] * dys[i]) * alpha
      const scale = length > MAX_STEP ? MAX_STEP / length : alpha
      xs[i] += dxs[i] * scale
      ys[i] += dys[i] * scale
    }
  }
  const out = new Map<string, Point>()
  nodes.forEach((node, i) => out.set(node.id, { x: xs[i], y: ys[i] }))
  return out
}

function addRepulsion(
  xs: Float64Array,
  ys: Float64Array,
  dxs: Float64Array,
  dys: Float64Array,
  fixed: Uint8Array,
  strength: number,
  cutoff: number,
  rng: () => number,
) {
  if (strength <= 0) return
  const n = xs.length
  const cellKey = (cx: number, cy: number) => (cx + CELL_OFFSET) * CELL_STRIDE + (cy + CELL_OFFSET)
  const cells = new Map<number, number[]>()
  for (let i = 0; i < n; i++) {
    const key = cellKey(Math.floor(xs[i] / cutoff), Math.floor(ys[i] / cutoff))
    const bucket = cells.get(key)
    if (bucket) bucket.push(i)
    else cells.set(key, [i])
  }
  for (let i = 0; i < n; i++) {
    const cx = Math.floor(xs[i] / cutoff)
    const cy = Math.floor(ys[i] / cutoff)
    for (let gx = -1; gx <= 1; gx++) {
      for (let gy = -1; gy <= 1; gy++) {
        const bucket = cells.get(cellKey(cx + gx, cy + gy))
        if (!bucket) continue
        for (const j of bucket) {
          if (j <= i) continue
          let ox = xs[i] - xs[j]
          let oy = ys[i] - ys[j]
          let d = Math.sqrt(ox * ox + oy * oy)
          if (d === 0) {
            ox = rng() - 0.5
            oy = rng() - 0.5
            d = Math.sqrt(ox * ox + oy * oy) || 1
          }
          if (d > cutoff) continue
          const f = (strength * REPEL_SCALE) / (d * d)
          const fx = (ox / d) * f
          const fy = (oy / d) * f
          if (!fixed[i]) {
            dxs[i] += fx
            dys[i] += fy
          }
          if (!fixed[j]) {
            dxs[j] -= fx
            dys[j] -= fy
          }
        }
      }
    }
  }
}

function addSprings(
  xs: Float64Array,
  ys: Float64Array,
  dxs: Float64Array,
  dys: Float64Array,
  fixed: Uint8Array,
  pairs: number[],
  linkDistance: number,
  k: number,
) {
  for (let p = 0; p < pairs.length; p += 2) {
    const a = pairs[p]
    const b = pairs[p + 1]
    const d = Math.sqrt((xs[b] - xs[a]) ** 2 + (ys[b] - ys[a]) ** 2) || 1
    const pull = ((d - linkDistance) * k) / d / 2
    const fx = (xs[b] - xs[a]) * pull
    const fy = (ys[b] - ys[a]) * pull
    if (!fixed[a]) {
      dxs[a] += fx
      dys[a] += fy
    }
    if (!fixed[b]) {
      dxs[b] -= fx
      dys[b] -= fy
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
