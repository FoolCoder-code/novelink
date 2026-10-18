import { describe, expect, it } from 'vitest'
import type { GraphData, GraphFilters, GraphNode } from '@/api/graph'
import { visibleGraph, withinHops } from './filter'

function node(id: string, typeId = 'char', name = id): GraphNode {
  return { id, name, handle: `@${id}`, typeId, source: 'own', hasImage: false }
}

const NONE: GraphFilters = { showOrphans: true, typeIds: [], relationKinds: [], search: '', showAliasOff: false }

const data: GraphData = {
  version: 'v1',
  nodes: [node('a', 'char', '林默'), node('b', 'loc', '灰港'), node('c', 'char', 'Ann'), node('d', 'item', 'Lamp'), node('e', 'char', 'Lonely')],
  edges: [
    { id: 'e1', sourceId: 'a', targetId: 'b', kind: '出身', bidirectional: false, aliasesEnabled: true },
    { id: 'e2', sourceId: 'b', targetId: 'c', kind: '駐地', bidirectional: true, aliasesEnabled: true },
    { id: 'e3', sourceId: 'c', targetId: 'd', kind: '持有', bidirectional: false, aliasesEnabled: true },
    { id: 'e4', sourceId: 'a', targetId: 'ghost', kind: '同伴', bidirectional: false, aliasesEnabled: true },
  ],
}

const ids = (nodes: GraphNode[]) => nodes.map((n) => n.id).sort()

describe('visibleGraph', () => {
  it('keeps everything except edges to missing nodes when no filter is set', () => {
    const out = visibleGraph(data, NONE)
    expect(ids(out.nodes)).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(out.edges.map((e) => e.id)).toEqual(['e1', 'e2', 'e3'])
  })

  it('hides listed types and the edges that touch them', () => {
    const out = visibleGraph(data, { ...NONE, typeIds: ['loc'] })
    expect(ids(out.nodes)).toEqual(['a', 'c', 'd', 'e'])
    expect(out.edges.map((e) => e.id)).toEqual(['e3'])
  })

  it('hides listed relation kinds without hiding their nodes', () => {
    const out = visibleGraph(data, { ...NONE, relationKinds: ['持有'] })
    expect(ids(out.nodes)).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(out.edges.map((e) => e.id)).toEqual(['e1', 'e2'])
  })

  it('matches search against name and handle, ignoring case and surrounding spaces', () => {
    expect(ids(visibleGraph(data, { ...NONE, search: '  ANN ' }).nodes)).toEqual(['c'])
    expect(ids(visibleGraph(data, { ...NONE, search: '@d' }).nodes)).toEqual(['d'])
  })

  it('drops orphans when showOrphans is off', () => {
    const out = visibleGraph(data, { ...NONE, showOrphans: false })
    expect(ids(out.nodes)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('limits to the centre and its hops when focus is set', () => {
    const one = visibleGraph(data, NONE, { centerId: 'b', hops: 1 })
    expect(ids(one.nodes)).toEqual(['a', 'b', 'c'])
    expect(one.edges.map((e) => e.id)).toEqual(['e1', 'e2'])
    const two = visibleGraph(data, NONE, { centerId: 'b', hops: 2 })
    expect(ids(two.nodes)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('shows nothing for a focus centre that is filtered out', () => {
    const out = visibleGraph(data, { ...NONE, typeIds: ['char'] }, { centerId: 'a', hops: 2 })
    expect(out.nodes).toEqual([])
  })
})

describe('withinHops', () => {
  it('follows edges in both directions', () => {
    const reach = withinHops('d', 2, data.edges)
    expect([...reach].sort()).toEqual(['b', 'c', 'd'])
  })

  it('reaches only the centre when it has no edges', () => {
    expect([...withinHops('e', 3, data.edges)]).toEqual(['e'])
  })
})
