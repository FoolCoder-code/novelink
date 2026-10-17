import type { GraphEdge } from '@/api/graph'

export const DIMMED_ALPHA = 0.4

/** Neighbors of the selected entry, plus the entry itself. Null when nothing is selected. */
export function litNodeIds(selectedId: string | null, edges: GraphEdge[]): Set<string> | null {
  if (selectedId === null) return null
  const lit = new Set([selectedId])
  for (const edge of edges) {
    if (edge.sourceId === selectedId) lit.add(edge.targetId)
    if (edge.targetId === selectedId) lit.add(edge.sourceId)
  }
  return lit
}

export function nodeAlpha(id: string, lit: Set<string> | null): number {
  return lit === null || lit.has(id) ? 1 : DIMMED_ALPHA
}

export function edgeAlpha(edge: GraphEdge, selectedId: string | null): number {
  if (selectedId === null) return 1
  return edge.sourceId === selectedId || edge.targetId === selectedId ? 1 : DIMMED_ALPHA
}
