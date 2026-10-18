import type { RelRow } from './relationRows'

export function isGroupRow(row: RelRow): boolean {
  return row.relation.origin === 'group'
}

// A group relation is editable only when the backend marks an end inherited.
export function isLocked(row: RelRow): boolean {
  return isGroupRow(row) && !row.editable
}

export function isEditable(row: RelRow): boolean {
  return row.ownSide !== null && !isLocked(row)
}

// A one-way relation holds its aliases on the target side, so its source end has none.
export function holdsNoAliases(row: RelRow, entryId: string): boolean {
  return !row.relation.bidirectional && row.relation.sourceEntryId === entryId
}

// Only a one-way relation from this entry has no own side to edit.
export function isOneWaySource(row: RelRow, entryId: string): boolean {
  return !row.relation.bidirectional && row.relation.sourceEntryId === entryId && !isGroupRow(row)
}

// A value is edited on the other page only when that end holds a side here.
export function editedOnOtherPage(row: RelRow, entryId: string): boolean {
  return !isGroupRow(row) && (row.relation.bidirectional || row.relation.sourceEntryId === entryId)
}
