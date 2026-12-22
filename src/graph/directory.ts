import { compareNames, nameFinder } from '@/utils/names'

/** The list of all entries beside the graph. */
export interface DirectoryRow {
  id: string
  name: string
  handle: string
  typeId: string
  typeName: string
  shape: string
  color: string
  /** Number of relations. */
  relations: number
  /** The filters keep it out of the graph, also when it is selected. */
  hidden: boolean
  /** It is in the graph now. */
  shown: boolean
}

export type DirectoryGroup = 'type' | 'none'
export type DirectorySort = 'relations' | 'name'

export type DirectoryItem = { kind: 'heading'; id: string; name: string; count: number; open: boolean } | { kind: 'row'; row: DirectoryRow }

/**
 * The rows in order, with a heading before each type when they are grouped. Types keep the order
 * of `types`. The rows of a type in `closed` are left out, but not while something is looked for.
 */
export function arrangeDirectory(rows: DirectoryRow[], types: string[], query: { text: string; group: DirectoryGroup; sort: DirectorySort; onlyShown?: boolean }, closed: string[] = []): DirectoryItem[] {
  const matches = nameFinder(query.text)
  const found = rows.filter((row) => (!query.onlyShown || row.shown) && matches(row.name, row.handle))
  const byName = (a: DirectoryRow, b: DirectoryRow) => compareNames(a.name, b.name)
  found.sort(query.sort === 'name' ? byName : (a, b) => b.relations - a.relations || byName(a, b))
  if (query.group === 'none') return found.map((row) => ({ kind: 'row', row }))
  const groups = new Map<string, DirectoryRow[]>(types.map((id) => [id, []]))
  for (const row of found) {
    const group = groups.get(row.typeId)
    if (group) group.push(row)
    else groups.set(row.typeId, [row])
  }
  return [...groups].flatMap(([id, own]): DirectoryItem[] => {
    if (own.length === 0) return []
    const open = query.text.trim() !== '' || !closed.includes(id)
    return [{ kind: 'heading', id, name: own[0].typeName, count: own.length, open }, ...(open ? own.map((row) => ({ kind: 'row' as const, row })) : [])]
  })
}
