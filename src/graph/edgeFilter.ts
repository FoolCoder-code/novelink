import type { GraphEdge } from '@/api/graph'

/** Drops edges whose relation has its aliases off, unless `showAliasesOff` keeps them. */
export function filterAliasesOff(edges: GraphEdge[], showAliasesOff: boolean): GraphEdge[] {
  return showAliasesOff ? edges : edges.filter((edge) => edge.aliasesEnabled)
}
