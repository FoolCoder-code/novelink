import type { Relation, RelationAlias, RelationEnds } from '@/api/timeline'
import type { EntryName } from '@/api/summary'
import { formatMention } from '@/db/mention'

export type Direction = 'out' | 'in' | 'both'
export type AliasSide = RelationAlias['side']

export interface RelRow {
  relation: Relation
  ownSide: AliasSide | null
  ownValues: RelationAlias[]
  otherValues: RelationAlias[]
  direction: Direction
  otherId: string
  editable: boolean
}

export function otherOf(relation: Relation, id: string): string {
  return relation.sourceEntryId === id ? relation.targetEntryId : relation.sourceEntryId
}

// Legacy 'source' rows on one-way relations are hidden.
function valuesOn(relation: Relation, aliases: RelationAlias[], side: AliasSide | null): RelationAlias[] {
  if (side === null) return []
  return aliases.filter((a) => a.side === side && (relation.bidirectional || a.side !== 'source'))
}

// aliasLists[i] holds the aliases of ends[i].
export function buildRelRows(entryId: string, ends: RelationEnds[], aliasLists: RelationAlias[][]): RelRow[] {
  return ends.map(({ relation, ownSide, otherSide, editable }, i) => {
    const out = relation.sourceEntryId === entryId
    const mySide: AliasSide = out ? 'source' : 'target'
    return {
      relation,
      ownSide,
      ownValues: valuesOn(relation, aliasLists[i], ownSide ?? mySide),
      otherValues: valuesOn(relation, aliasLists[i], otherSide),
      direction: relation.bidirectional ? 'both' : out ? 'out' : 'in',
      otherId: otherOf(relation, entryId),
      editable: editable === true,
    }
  })
}

// Index follows the side's sort order. Null until the other entry has a handle.
export function aliasMention(
  row: RelRow,
  alias: RelationAlias,
  index: number,
  self: { entryId: string; handle: string },
  names: Record<string, EntryName>,
): string | null {
  const otherHandle = names[row.otherId]?.handle
  if (!otherHandle) return null
  const iAmSource = row.relation.sourceEntryId === self.entryId
  const heldByMe = (alias.side === 'source') === iAmSource
  const [holder, other] = heldByMe ? [self.handle, otherHandle] : [otherHandle, self.handle]
  return formatMention({ handle: holder, head: row.relation.kind, other, idx: index + 1 })
}
