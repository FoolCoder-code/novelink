import { describe, expect, it } from 'vitest'
import { arrangeDirectory, type DirectoryItem, type DirectoryRow } from './directory'

const row = (id: string, typeId: string, relations: number, name = id): DirectoryRow => ({ id, name, handle: `h-${id}`, typeId, typeName: `T${typeId}`, shape: 'circle', color: 'entity-character', relations, hidden: false, shown: id !== 'c' })
const rows = [row('b', '2', 1), row('a', '2', 1), row('c', '1', 5), row('d', '2', 9), row('x', 'gone', 0)]
const text = (items: DirectoryItem[]) => items.map((item) => (item.kind === 'heading' ? `#${item.name}:${item.count}` : item.row.id))

describe('arrangeDirectory', () => {
  it('puts the busiest first, then by name', () => {
    expect(text(arrangeDirectory(rows, ['1', '2'], { text: '', group: 'none', sort: 'relations' }))).toEqual(['d', 'c', 'a', 'b', 'x'])
    expect(text(arrangeDirectory(rows, ['1', '2'], { text: '', group: 'none', sort: 'name' }))).toEqual(['a', 'b', 'c', 'd', 'x'])
  })

  it('groups in the order of the types, skips empty ones and keeps a row whose type is missing', () => {
    expect(text(arrangeDirectory(rows, ['3', '1', '2'], { text: '', group: 'type', sort: 'relations' }))).toEqual(['#T1:1', 'c', '#T2:3', 'd', 'a', 'b', '#Tgone:1', 'x'])
  })

  it('can keep to the entries that are in the graph', () => {
    expect(text(arrangeDirectory(rows, ['1', '2'], { text: '', group: 'type', sort: 'name', onlyShown: true }))).toEqual(['#T2:3', 'a', 'b', 'd', '#Tgone:1', 'x'])
  })

  it('leaves out the rows of a closed type, but finds inside of it', () => {
    const closed = (find: string) => arrangeDirectory(rows, ['1', '2'], { text: find, group: 'type', sort: 'name' }, ['2'])
    expect(text(closed(''))).toEqual(['#T1:1', 'c', '#T2:3', '#Tgone:1', 'x'])
    expect(text(closed('h-d'))).toEqual(['#T2:1', 'd'])
    expect(closed('').map((item) => item.kind === 'heading' && item.open)).toEqual([true, false, false, true, false])
  })

  it('finds by name or handle and does not change its input', () => {
    const before = [...rows]
    expect(text(arrangeDirectory(rows, ['1', '2'], { text: ' H-C ', group: 'none', sort: 'name' }))).toEqual(['c'])
    expect(rows).toEqual(before)
  })
})
