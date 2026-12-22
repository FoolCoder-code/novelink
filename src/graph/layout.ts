export interface Point {
  x: number
  y: number
}

export interface LayoutLink {
  source: string
  target: string
}

/** Side of the square that a new node gets to start in, in world units. The forces spread them from there. */
const START_ROOM = 60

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

/**
 * The links as [a0, b0, a1, b1, ...] over the order of `ids`. Two entries pull on each other once,
 * however many relations they have. Links to themselves or to missing entries are left out.
 */
export function linkPairs(ids: string[], links: LayoutLink[]): Int32Array {
  const index = new Map(ids.map((id, i) => [id, i]))
  const seen = new Set<number>()
  const out: number[] = []
  for (const { source, target } of links) {
    const a = index.get(source)
    const b = index.get(target)
    if (a === undefined || b === undefined || a === b) continue
    const key = Math.min(a, b) * ids.length + Math.max(a, b)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(a, b)
  }
  return Int32Array.from(out)
}

export function neighborMap(links: LayoutLink[]): Map<string, Set<string>> {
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

/**
 * Where the nodes that are not in `known` start: around their neighbours, else on a ring around
 * what is there. The ring has the area that they ask for, so the first graph starts as a disc.
 */
export function placeNew(ids: string[], links: LayoutLink[], known: Map<string, Point>, seed: number): Map<string, Point> {
  const fresh = ids.filter((id) => !known.has(id))
  if (fresh.length === 0) return new Map()
  const rng = createRng(seed)
  const neighbors = neighborMap(links)
  let inner = 0
  for (const { x, y } of known.values()) inner = Math.max(inner, Math.hypot(x, y))
  const area = fresh.length * START_ROOM * START_ROOM
  const width = Math.sqrt(area / Math.PI + inner * inner) - inner
  const spread = Math.sqrt(area)
  return new Map(
    fresh.map((id) => {
      const near = [...(neighbors.get(id) ?? [])].flatMap((other) => known.get(other) ?? [])
      if (near.length > 0) {
        const mean = (axis: 'x' | 'y') => near.reduce((sum, p) => sum + p[axis], 0) / near.length
        return [id, { x: mean('x') + (rng() - 0.5) * spread, y: mean('y') + (rng() - 0.5) * spread }]
      }
      const angle = rng() * 2 * Math.PI
      const radius = inner + Math.sqrt(rng()) * width
      return [id, { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius }]
    }),
  )
}
