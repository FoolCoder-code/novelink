import type { GraphEdge } from '@/api/graph'

export const DIMMED_ALPHA = 0.2

/** Neighbors of the entry in focus (hovered, else selected), plus the entry itself. Null when there is none. */
export function litNodeIds(selectedId: string | null, edges: GraphEdge[]): Set<string> | null {
  if (selectedId === null) return null
  const lit = new Set([selectedId])
  for (const edge of edges) {
    if (edge.sourceId === selectedId) lit.add(edge.targetId)
    if (edge.targetId === selectedId) lit.add(edge.sourceId)
  }
  return lit
}

/** `strength` runs from 0 (nothing dimmed) to 1, so the rest of the graph can fade instead of jump. */
function dimmed(strength: number): number {
  return DIMMED_ALPHA + (1 - DIMMED_ALPHA) * (1 - strength)
}

export function nodeAlpha(id: string, lit: Set<string> | null, strength = 1): number {
  return lit === null || lit.has(id) ? 1 : dimmed(strength)
}

export function edgeAlpha(edge: GraphEdge, selectedId: string | null, strength = 1): number {
  if (selectedId === null) return 1
  return edge.sourceId === selectedId || edge.targetId === selectedId ? 1 : dimmed(strength)
}
