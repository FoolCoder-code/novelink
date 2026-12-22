import { compareNames, nameFinder } from '@/utils/names'
/** `out` points from the selected node to the neighbor, `in` the reverse, `both` is two-way. */
export type Direction = 'in' | 'out' | 'both'

export type ConnectionSort = 'name' | 'kind' | 'type'

export interface ConnectionTarget {
  id: string
  name: string
  handle: string
  typeId: string
  typeName: string
  shape: string
  color: string
}

export interface Connection {
  edgeId: string
  kind: string
  direction: Direction
  other: ConnectionTarget
}

export type ConnectionGroups = Record<Direction, Connection[]>

export function groupConnections(list: Connection[]): ConnectionGroups {
  const groups: ConnectionGroups = { in: [], out: [], both: [] }
  for (const connection of list) groups[connection.direction].push(connection)
  return groups
}

/** A `null` type keeps every type. The search matches the neighbor's name or handle. */
export function filterConnections(list: Connection[], typeId: string | null, search: string): Connection[] {
  const found = nameFinder(search)
  return list.filter(
    (connection) =>
      (typeId === null || connection.other.typeId === typeId) &&
      found(connection.other.name, connection.other.handle),
  )
}

/** Returns a new list. Equal keys fall back to the neighbor's name, then the edge id. */
export function sortConnections(list: Connection[], sort: ConnectionSort): Connection[] {
  const keyOf = (connection: Connection): string => {
    if (sort === 'kind') return connection.kind
    if (sort === 'type') return connection.other.typeName
    return connection.other.name
  }
  return [...list].sort(
    (a, b) =>
      compareNames(keyOf(a), keyOf(b)) ||
      compareNames(a.other.name, b.other.name) ||
      a.edgeId.localeCompare(b.edgeId),
  )
}

/** Each distinct neighbor type once, by name. Feeds the type filter. */
export function connectionTypes(list: Connection[]): { id: string; name: string }[] {
  const byId = new Map<string, string>()
  for (const connection of list) byId.set(connection.other.typeId, connection.other.typeName)
  return [...byId]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => compareNames(a.name, b.name))
}
