import type { GraphData, GraphEdge, GraphFilters, GraphNode } from '@/api/graph'

export interface FocusOptions {
  centerId: string
  hops: number
}

export interface VisibleGraph {
  nodes: GraphNode[]
  edges: GraphEdge[]
}

/**
 * Hidden lists: `typeIds` and `relationKinds` name what is hidden, so an empty list shows everything.
 * Edges with a missing endpoint are dropped first.
 */
export function visibleGraph(data: GraphData, filters: GraphFilters, focus: FocusOptions | null = null): VisibleGraph {
  const ids = new Set(data.nodes.map((node) => node.id))
  const hiddenTypes = new Set(filters.typeIds)
  const hiddenKinds = new Set(filters.relationKinds)
  const query = filters.search.trim().toLocaleLowerCase()

  let nodes = data.nodes.filter((node) => !hiddenTypes.has(node.typeId) && matchesSearch(node, query))
  let kept = new Set(nodes.map((node) => node.id))
  let edges = data.edges.filter(
    (edge) => ids.has(edge.sourceId) && ids.has(edge.targetId) && !hiddenKinds.has(edge.kind) && kept.has(edge.sourceId) && kept.has(edge.targetId),
  )

  if (!filters.showOrphans) {
    const connected = new Set(edges.flatMap((edge) => [edge.sourceId, edge.targetId]))
    nodes = nodes.filter((node) => connected.has(node.id))
    kept = new Set(nodes.map((node) => node.id))
    edges = edges.filter((edge) => kept.has(edge.sourceId) && kept.has(edge.targetId))
  }

  if (focus) {
    const reach = withinHops(focus.centerId, focus.hops, edges)
    nodes = nodes.filter((node) => reach.has(node.id))
    edges = edges.filter((edge) => reach.has(edge.sourceId) && reach.has(edge.targetId))
  }
  return { nodes, edges }
}

function matchesSearch(node: GraphNode, query: string): boolean {
  if (query === '') return true
  return node.name.toLocaleLowerCase().includes(query) || node.handle.toLocaleLowerCase().includes(query)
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
