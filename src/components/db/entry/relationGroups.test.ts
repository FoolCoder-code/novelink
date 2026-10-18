import { describe, expect, it } from 'vitest'
import type { Relation } from '@/api/timeline'
import { countCounterparts, groupRows } from './relationGroups'
import type { RelRow } from './relationRows'

const names: Record<string, string> = { a: 'Ann', b: 'Bob', c: 'Cy' }
const nameOf = (id: string) => names[id] ?? id

function row(id: string, otherId: string, kind: string, createdAt: number): RelRow {
  const relation: Relation = { id, sourceEntryId: 'me', targetEntryId: otherId, kind, createdAt, bidirectional: false, aliasesEnabled: true }
  return { relation, ownSide: 'source', ownValues: [], otherValues: [], direction: 'out', otherId, editable: true }
}

const rows = [row('r1', 'b', 'zeta', 3), row('r2', 'a', 'alpha', 1), row('r3', 'b', 'beta', 2)]

describe('groupRows', () => {
  it('sorts by target name, then kind, when sorting by target', () => {
    const [group] = groupRows(rows, 'none', 'target', nameOf)
    expect(group.items.map((r) => r.relation.id)).toEqual(['r2', 'r3', 'r1'])
  })

  it('sorts by kind', () => {
    const [group] = groupRows(rows, 'none', 'kind', nameOf)
    expect(group.items.map((r) => r.relation.kind)).toEqual(['alpha', 'beta', 'zeta'])
  })

  it('sorts by creation order', () => {
    const [group] = groupRows(rows, 'none', 'created', nameOf)
    expect(group.items.map((r) => r.relation.id)).toEqual(['r2', 'r3', 'r1'])
  })

  it('keeps one ungrouped list without a heading when grouping is off', () => {
    const groups = groupRows(rows, 'none', 'target', nameOf)
    expect(groups).toEqual([{ key: 'all', label: '', counterpartId: null, items: expect.any(Array) }])
    expect(groups[0].items).toHaveLength(3)
  })

  it('groups by counterpart and names the counterpart', () => {
    const groups = groupRows(rows, 'target', 'target', nameOf)
    expect(groups.map((g) => [g.key, g.counterpartId, g.label, g.items.length])).toEqual([
      ['a', 'a', '', 1],
      ['b', 'b', '', 2],
    ])
  })

  it('groups by kind and labels each group with its kind', () => {
    const groups = groupRows(rows, 'kind', 'target', nameOf)
    expect(groups.map((g) => [g.key, g.counterpartId, g.label])).toEqual([
      ['alpha', null, 'alpha'],
      ['beta', null, 'beta'],
      ['zeta', null, 'zeta'],
    ])
  })

  it('does not reorder the input rows', () => {
    const before = rows.map((r) => r.relation.id)
    groupRows(rows, 'none', 'kind', nameOf)
    expect(rows.map((r) => r.relation.id)).toEqual(before)
  })
})

describe('countCounterparts', () => {
  it('counts rows per counterpart', () => {
    const counts = countCounterparts(rows)
    expect(counts.get('a')).toBe(1)
    expect(counts.get('b')).toBe(2)
    expect(counts.get('c')).toBeUndefined()
  })
})
