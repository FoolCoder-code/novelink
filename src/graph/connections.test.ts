import { describe, expect, it } from 'vitest'
import {
  connectionTypes,
  filterConnections,
  groupConnections,
  sortConnections,
  type Connection,
  type Direction,
} from './connections'

function connection(edgeId: string, direction: Direction, name: string, kind: string, typeId = 'char', typeName = '角色'): Connection {
  return {
    edgeId,
    kind,
    direction,
    other: { id: `n-${edgeId}`, name, handle: '', typeId, typeName, shape: 'circle', color: 'entity-character' },
  }
}

const list: Connection[] = [
  connection('e1', 'out', 'Beta', '長官', 'char', '角色'),
  connection('e2', 'in', 'alpha', '隸屬', 'loc', '地點'),
  connection('e3', 'both', 'Gamma', '同伴', 'char', '角色'),
  connection('e4', 'out', 'Delta', '出身', 'loc', '地點'),
]

const ids = (items: Connection[]) => items.map((item) => item.edgeId)

describe('groupConnections', () => {
  it('splits connections into incoming, outgoing and two-way groups', () => {
    const groups = groupConnections(list)
    expect(ids(groups.in)).toEqual(['e2'])
    expect(ids(groups.out)).toEqual(['e1', 'e4'])
    expect(ids(groups.both)).toEqual(['e3'])
  })

  it('keeps the input order inside each group', () => {
    const groups = groupConnections([list[3], list[0], list[1]])
    expect(ids(groups.out)).toEqual(['e4', 'e1'])
  })

  it('returns three empty groups for no connections', () => {
    expect(groupConnections([])).toEqual({ in: [], out: [], both: [] })
  })

  it('keeps every direction value in exactly one group', () => {
    const directions: Direction[] = ['in', 'out', 'both']
    for (const direction of directions) {
      const groups = groupConnections([connection('x', direction, 'X', 'k')])
      const filled = directions.filter((key) => groups[key].length === 1)
      expect(filled).toEqual([direction])
    }
  })
})

describe('filterConnections', () => {
  it('keeps everything when the type is null and the search is empty', () => {
    expect(ids(filterConnections(list, null, ''))).toEqual(['e1', 'e2', 'e3', 'e4'])
  })

  it('keeps only the chosen neighbor type', () => {
    expect(ids(filterConnections(list, 'loc', ''))).toEqual(['e2', 'e4'])
    expect(filterConnections(list, 'missing', '')).toEqual([])
  })

  it('matches the neighbor name without regard to case', () => {
    expect(ids(filterConnections(list, null, 'ALPHA'))).toEqual(['e2'])
    expect(ids(filterConnections(list, null, 'a'))).toEqual(['e1', 'e2', 'e3', 'e4'])
  })

  it('ignores surrounding spaces in the search', () => {
    expect(ids(filterConnections(list, null, '  gamma  '))).toEqual(['e3'])
  })

  it('does not match on the relation kind or the type name', () => {
    expect(filterConnections(list, null, '長官')).toEqual([])
    expect(filterConnections(list, null, '地點')).toEqual([])
  })

  it('applies the type and the search together', () => {
    expect(ids(filterConnections(list, 'char', 'a'))).toEqual(['e1', 'e3'])
    expect(filterConnections(list, 'loc', 'gamma')).toEqual([])
  })

  it('does not change the input list', () => {
    const copy = [...list]
    filterConnections(list, 'char', '')
    expect(list).toEqual(copy)
  })
})

describe('sortConnections', () => {
  it('sorts by neighbor name, ignoring case', () => {
    expect(ids(sortConnections(list, 'name'))).toEqual(['e2', 'e1', 'e4', 'e3'])
  })

  it('sorts by relation kind', () => {
    const kinds = [
      connection('e1', 'out', 'n', 'zeta'),
      connection('e2', 'out', 'n', 'eta'),
      connection('e3', 'out', 'n', 'beta'),
      connection('e4', 'out', 'n', 'alpha'),
    ]
    expect(ids(sortConnections(kinds, 'kind'))).toEqual(['e4', 'e3', 'e2', 'e1'])
  })

  it('sorts by neighbor type name and falls back to name inside a type', () => {
    const types = [
      connection('e1', 'out', 'Beta', 'k', 'char', 'Role'),
      connection('e2', 'out', 'alpha', 'k', 'loc', 'Place'),
      connection('e3', 'out', 'Gamma', 'k', 'char', 'Role'),
      connection('e4', 'out', 'Delta', 'k', 'loc', 'Place'),
    ]
    expect(ids(sortConnections(types, 'type'))).toEqual(['e2', 'e4', 'e1', 'e3'])
  })

  it('breaks equal keys by neighbor name, then edge id', () => {
    const tied = [
      connection('b', 'out', 'Same', 'k'),
      connection('a', 'out', 'Same', 'k'),
      connection('c', 'out', 'Earlier', 'k'),
    ]
    expect(ids(sortConnections(tied, 'kind'))).toEqual(['c', 'a', 'b'])
  })

  it('returns a new array and leaves the input order alone', () => {
    const sorted = sortConnections(list, 'name')
    expect(sorted).not.toBe(list)
    expect(ids(list)).toEqual(['e1', 'e2', 'e3', 'e4'])
  })

  it('returns an empty list for no connections', () => {
    expect(sortConnections([], 'kind')).toEqual([])
  })
})

describe('connectionTypes', () => {
  it('lists each neighbor type once, sorted by name', () => {
    const types = [
      connection('e1', 'out', 'a', 'k', 'char', 'Role'),
      connection('e2', 'out', 'b', 'k', 'loc', 'Place'),
      connection('e3', 'out', 'c', 'k', 'char', 'Role'),
    ]
    expect(connectionTypes(types)).toEqual([
      { id: 'loc', name: 'Place' },
      { id: 'char', name: 'Role' },
    ])
  })

  it('returns nothing for no connections', () => {
    expect(connectionTypes([])).toEqual([])
  })
})
