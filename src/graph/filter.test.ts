import { describe, expect, it } from 'vitest'
import type { GraphData, GraphFilters, GraphNode } from '@/api/graph'
import { GRAPH_SETTINGS_DEFAULTS } from '@/api/graph'
import { activeFilters, rareMinimum, visibleGraph, withinHops } from './filter'

function node(id: string, typeId = 'char', name = id): GraphNode {
  return { id, name, handle: `@${id}`, typeId, source: 'own', hasImage: false }
}

const NONE: GraphFilters = GRAPH_SETTINGS_DEFAULTS.filters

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
    const one = visibleGraph(data, NONE, null, { centerId: 'b', hops: 1 })
    expect(ids(one.nodes)).toEqual(['a', 'b', 'c'])
    expect(one.edges.map((e) => e.id)).toEqual(['e1', 'e2'])
    const two = visibleGraph(data, NONE, null, { centerId: 'b', hops: 2 })
    expect(ids(two.nodes)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('shows nothing for a focus centre that is filtered out', () => {
    const out = visibleGraph(data, { ...NONE, typeIds: ['char'] }, 'a', { centerId: 'a', hops: 2 })
    expect(out.nodes).toEqual([])
  })
})

describe('a main type', () => {
  const main = { ...NONE, mainTypeId: 'char' }

  it('shows only its entries, and the relations between them', () => {
    const out = visibleGraph(data, main)
    expect(ids(out.nodes)).toEqual(['a', 'c', 'e'])
    expect(out.edges).toEqual([])
  })

  it('adds what the selected entry is related to, of any type, hidden ones too', () => {
    const out = visibleGraph(data, { ...main, typeIds: ['loc', 'char'] }, 'a')
    expect(ids(out.nodes)).toEqual(['a', 'b', 'c', 'e'])
    expect(out.edges.map((e) => e.id)).toEqual(['e1', 'e2'])
  })

  it('adds a selected entry of another type with its neighbors', () => {
    expect(ids(visibleGraph(data, main, 'd').nodes)).toEqual(['a', 'c', 'd', 'e'])
  })

  it('counts every entry as reachable that only the main type holds back, and none that another filter does', () => {
    expect([...visibleGraph(data, main).reachable].sort()).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect([...visibleGraph(data, { ...main, search: '灰' }).reachable]).toEqual(['b'])
  })

  it('gives way to a focus', () => {
    expect(ids(visibleGraph(data, main, 'b', { centerId: 'b', hops: 1 }).nodes)).toEqual(['a', 'b', 'c'])
  })
})

describe('rare relation kinds', () => {
  const edge = (id: string, kind: string, sourceId = 'a', targetId = 'b') => ({ id, sourceId, targetId, kind, bidirectional: false, aliasesEnabled: true })
  const busy: GraphData = { ...data, edges: [...Array.from({ length: 8 }, (_, i) => edge(`k${i}`, '任職')), edge('r1', '仇敵', 'a', 'c'), edge('r2', '暗戀', 'c', 'd')] }
  const kinds = (filters: Partial<GraphFilters>, selected: string | null = null) => [...new Set(visibleGraph(busy, { ...NONE, ...filters }, selected).edges.map((e) => e.kind))]

  it('hides kinds below the given number, and nothing when switched off', () => {
    expect(kinds({ rareKinds: 'fixed', rareMin: 2 })).toEqual(['任職'])
    expect(kinds({ rareKinds: 'fixed', rareMin: 1 })).toEqual(['任職', '仇敵', '暗戀'])
    expect(kinds({ rareKinds: 'off', rareMin: 9 })).toEqual(['任職', '仇敵', '暗戀'])
  })

  it('takes half of the average as the automatic minimum', () => {
    const auto = { rareKinds: 'auto' as const, rareMin: 99, rareTop: 1 }
    expect(rareMinimum(new Map([['x', 8], ['y', 1], ['z', 1]]), auto)).toBe(2)
    expect(rareMinimum(new Map([['x', 5], ['y', 5]]), auto)).toBe(3)
    expect(rareMinimum(new Map([['x', 1], ['y', 1]]), auto)).toBe(1)
    expect(rareMinimum(new Map(), auto)).toBe(0)
  })

  it('keeps the given percent of the kinds, and those tied with the last one', () => {
    const counts = new Map([['a', 9], ['b', 5], ['c', 5], ['d', 2], ['e', 1]])
    const shown = (rareTop: number) => [...counts].filter(([, n]) => n >= rareMinimum(counts, { rareKinds: 'top', rareMin: 99, rareTop })).map(([kind]) => kind)
    expect(shown(1)).toEqual(['a'])
    expect(shown(20)).toEqual(['a'])
    expect(shown(21)).toEqual(['a', 'b', 'c'])
    expect(shown(80)).toEqual(['a', 'b', 'c', 'd'])
    expect(shown(100)).toEqual(['a', 'b', 'c', 'd', 'e'])
  })

  it('still shows the rare relations of the selected entry, but not the ones that the user hides', () => {
    expect(kinds({ rareKinds: 'auto' }, 'c')).toEqual(['任職', '仇敵', '暗戀'])
    expect(kinds({ rareKinds: 'auto', relationKinds: ['仇敵'] }, 'c')).toEqual(['任職', '暗戀'])
  })
})

describe('activeFilters', () => {
  it('counts what holds something back, and hidden types only without a main type', () => {
    expect(activeFilters(NONE)).toBe(0)
    expect(activeFilters({ ...NONE, showAliasOff: true, search: ' ' })).toBe(0)
    expect(activeFilters({ ...NONE, typeIds: ['x'], relationKinds: ['y'], search: 'z', showOrphans: false, rareKinds: 'auto' })).toBe(5)
    expect(activeFilters({ ...NONE, typeIds: ['x'], mainTypeId: 'char' })).toBe(1)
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
