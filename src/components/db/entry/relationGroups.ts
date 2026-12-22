import { compareNames } from '@/utils/names'
import type { RelRow } from './relationRows'

export interface RowGroup {
  key: string
  label: string
  counterpartId: string | null
  items: RelRow[]
}

type NameOf = (id: string) => string

// Target order keeps rows with the same counterpart adjacent: name, then id, then kind.
function compareBy(sortKey: string, nameOf: NameOf): (a: RelRow, b: RelRow) => number {
  const byKind = (a: RelRow, b: RelRow) => compareNames(a.relation.kind, b.relation.kind)
  const byTarget = (a: RelRow, b: RelRow) =>
    compareNames(nameOf(a.otherId), nameOf(b.otherId)) || a.otherId.localeCompare(b.otherId) || byKind(a, b)
  switch (sortKey) {
    case 'kind':
      return byKind
    case 'created':
      return (a, b) => a.relation.createdAt - b.relation.createdAt
    default:
      return byTarget
  }
}

export function groupRows(rows: RelRow[], groupKey: string, sortKey: string, nameOf: NameOf): RowGroup[] {
  const sorted = [...rows].sort(compareBy(sortKey, nameOf))
  if (groupKey === 'none') return [{ key: 'all', label: '', counterpartId: null, items: sorted }]
  const byKey = new Map<string, RelRow[]>()
  for (const row of sorted) {
    const key = groupKey === 'target' ? row.otherId : row.relation.kind
    byKey.set(key, [...(byKey.get(key) ?? []), row])
  }
  return [...byKey].map(([key, items]) => {
    const counterpart = groupKey === 'target'
    return { key, label: counterpart ? '' : key, counterpartId: counterpart ? key : null, items }
  })
}

// Rows that share a counterpart show a count, so duplicates read as one pair.
export function countCounterparts(rows: RelRow[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const row of rows) counts.set(row.otherId, (counts.get(row.otherId) ?? 0) + 1)
  return counts
}
