import { nameFinder } from '@/utils/names'
import type { GraphData, GraphEdge, GraphFilters, GraphNode } from '@/api/graph'

export interface FocusOptions {
  centerId: string
  hops: number
}

export interface VisibleGraph {
  nodes: GraphNode[]
  edges: GraphEdge[]
  /** Entries that appear once they are selected, together with the visible ones. The filters rule out the rest. */
  reachable: Set<string>
}

/** Relations per kind. */
export function countKinds(edges: GraphEdge[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const edge of edges) counts.set(edge.kind, (counts.get(edge.kind) ?? 0) + 1)
  return counts
}

/**
 * The fewest relations a kind needs to be shown, or 0 when none is hidden. Automatic means half of what
 * a kind has on average, so a graph whose kinds are used about equally often loses none. `top` keeps that
 * share of the kinds, the most used first, and with the last of them all that are used as often.
 */
export function rareMinimum(counts: Map<string, number>, { rareKinds, rareMin, rareTop }: Pick<GraphFilters, 'rareKinds' | 'rareMin' | 'rareTop'>): number {
  if (rareKinds === 'off' || counts.size === 0) return 0
  if (rareKinds === 'fixed') return rareMin
  if (rareKinds === 'top') return [...counts.values()].sort((a, b) => b - a)[Math.ceil((counts.size * rareTop) / 100) - 1]
  const total = [...counts.values()].reduce((sum, count) => sum + count, 0)
  return Math.ceil(total / counts.size / 2)
}

/**
 * Hidden lists: `typeIds` and `relationKinds` name what is hidden, so an empty list shows everything.
 * A main type takes the place of the hidden types. The selected entry then brings in its neighbors of any type.
 * Its own relations also show when their kind is rare. Edges with a missing endpoint are dropped first.
 */
export function visibleGraph(data: GraphData, filters: GraphFilters, selectedId: string | null = null, focus: FocusOptions | null = null): VisibleGraph {
  const ids = new Set(data.nodes.map((node) => node.id))
  const hiddenTypes = new Set(filters.mainTypeId === null ? filters.typeIds : [])
  const hiddenKinds = new Set(filters.relationKinds)
  const counts = countKinds(data.edges)
  const minimum = rareMinimum(counts, filters)
  const found = nameFinder(filters.search)
  const touches = (edge: GraphEdge) => edge.sourceId === selectedId || edge.targetId === selectedId

  let nodes = data.nodes.filter((node) => !hiddenTypes.has(node.typeId) && found(node.name, node.handle))
  let edges = data.edges.filter((edge) => ids.has(edge.sourceId) && ids.has(edge.targetId) && !hiddenKinds.has(edge.kind) && (counts.get(edge.kind)! >= minimum || touches(edge)))
  const keep = (kept: Set<string>) => {
    nodes = nodes.filter((node) => kept.has(node.id))
    edges = edges.filter((edge) => kept.has(edge.sourceId) && kept.has(edge.targetId))
  }
  keep(new Set(nodes.map((node) => node.id)))
  if (!filters.showOrphans) keep(new Set(edges.flatMap((edge) => [edge.sourceId, edge.targetId])))
  const reachable = new Set(nodes.map((node) => node.id))

  // A focus is the narrower question, and its answer may be of any type.
  if (focus) keep(withinHops(focus.centerId, focus.hops, edges))
  else if (filters.mainTypeId !== null) {
    const shown = new Set(nodes.filter((node) => node.typeId === filters.mainTypeId || node.id === selectedId).map((node) => node.id))
    for (const edge of edges) if (touches(edge)) shown.add(edge.sourceId).add(edge.targetId)
    keep(shown)
  }
  return { nodes, edges, reachable }
}

/** How many of the filters hold something back. */
export function activeFilters(filters: GraphFilters): number {
  return [
    filters.mainTypeId !== null,
    filters.mainTypeId === null && filters.typeIds.length > 0,
    filters.relationKinds.length > 0,
    filters.rareKinds !== 'off',
    filters.search.trim() !== '',
    !filters.showOrphans,
  ].filter(Boolean).length
}

/** Breadth-first over edges in either direction. A centre that has no visible edge reaches only itself. */
export function withinHops(centerId: string, hops: number, edges: GraphEdge[]): Set<string> {
  const adjacent = new Map<string, string[]>()
  const link = (from: string, to: string) => adjacent.set(from, [...(adjacent.get(from) ?? []), to])
  for (const edge of edges) {
    link(edge.sourceId, edge.targetId)
    link(edge.targetId, edge.sourceId)
  }
  const reach = new Set([centerId])
  let frontier = [centerId]
  for (let step = 0; step < hops && frontier.length > 0; step++) {
    const next: string[] = []
    for (const id of frontier) {
      for (const other of adjacent.get(id) ?? []) {
        if (reach.has(other)) continue
        reach.add(other)
        next.push(other)
      }
    }
    frontier = next
  }
  return reach
}
