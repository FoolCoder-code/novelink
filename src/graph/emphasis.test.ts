import { describe, expect, it } from 'vitest'
import type { GraphEdge } from '@/api/graph'
import { DIMMED_ALPHA, edgeAlpha, litNodeIds, nodeAlpha } from './emphasis'

const edges: GraphEdge[] = [
  { id: '1', sourceId: 'a', targetId: 'b', kind: 'k', bidirectional: false, aliasesEnabled: true },
  { id: '2', sourceId: 'c', targetId: 'a', kind: 'k', bidirectional: true, aliasesEnabled: true },
  { id: '3', sourceId: 'c', targetId: 'd', kind: 'k', bidirectional: false, aliasesEnabled: true },
]

describe('selection emphasis', () => {
  it('lights everything when nothing is selected', () => {
    expect(litNodeIds(null, edges)).toBeNull()
    expect(nodeAlpha('zz', null)).toBe(1)
    expect(edgeAlpha(edges[2], null)).toBe(1)
  })

  it('lights the selected node and its neighbors in both directions', () => {
    const lit = litNodeIds('a', edges)!
    expect([...lit].sort()).toEqual(['a', 'b', 'c'])
    expect(nodeAlpha('d', lit)).toBe(DIMMED_ALPHA)
    expect(nodeAlpha('c', lit)).toBe(1)
  })

  it('fades the rest by the given strength', () => {
    const lit = litNodeIds('a', edges)!
    expect(nodeAlpha('d', lit, 0)).toBe(1)
    expect(nodeAlpha('d', lit, 0.5)).toBeCloseTo((1 + DIMMED_ALPHA) / 2, 10)
    expect(edgeAlpha(edges[2], 'a', 0.5)).toBeCloseTo((1 + DIMMED_ALPHA) / 2, 10)
  })

  it('keeps only edges touching the selection at full opacity', () => {
    expect(edgeAlpha(edges[0], 'a')).toBe(1)
    expect(edgeAlpha(edges[2], 'a')).toBe(DIMMED_ALPHA)
  })
})
