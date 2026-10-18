import { describe, expect, it } from 'vitest'
import type { GraphEdge } from '@/api/graph'
import { filterAliasesOff } from './edgeFilter'

const edges: GraphEdge[] = [
  { id: 'on', sourceId: 'a', targetId: 'b', kind: '師徒', bidirectional: false, aliasesEnabled: true },
  { id: 'off', sourceId: 'b', targetId: 'c', kind: '私交', bidirectional: true, aliasesEnabled: false },
]

describe('filterAliasesOff', () => {
  it('hides edges whose aliases are off by default', () => {
    expect(filterAliasesOff(edges, false).map((edge) => edge.id)).toEqual(['on'])
  })

  it('keeps every edge when showing aliases-off relations', () => {
    expect(filterAliasesOff(edges, true).map((edge) => edge.id)).toEqual(['on', 'off'])
  })

  it('returns an empty list for no edges', () => {
    expect(filterAliasesOff([], false)).toEqual([])
  })
})
