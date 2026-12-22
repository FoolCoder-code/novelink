import { compareNames } from '@/utils/names'
import type { Appearance } from '@/api/manuscript'
import type { EffectiveType } from '@/api/world'
import { CLOSE, OPEN, splitSegments } from '@/db/mentionToken'

export type CountSort = 'count-desc' | 'count-asc'

export interface EntryPreview {
  id: string
  typeId: string | null
  name: string
  typeName: string
  shape: string
  color: string
  /** Plain first line of the summary slot. Empty when the entry has none. */
  summary: string
  /** Titles from the top ancestor down to the first scene. Null when the entry is not in the manuscript. */
  firstAppearance: string[] | null
  mentionCount: number | null
  aliases: string[]
}

export interface AppearanceGroup {
  key: string
  typeName: string
  shape: string
  color: string
  rows: Appearance[]
}

/** Removes mention tokens and stray markers, keeping only the text runs. */
export function plainText(stored: string): string {
  return splitSegments(stored)
    .map((seg) => ('text' in seg ? seg.text.split(OPEN).join('').split(CLOSE).join('') : ''))
    .join('')
}

export function firstLine(text: string): string {
  return text.split('\n').map((line) => line.trim()).find((line) => line !== '') ?? ''
}

export function sortRows(rows: readonly Appearance[], sort: CountSort): Appearance[] {
  const direction = sort === 'count-desc' ? -1 : 1
  return [...rows].sort(
    (a, b) => direction * (a.count - b.count) || compareNames(a.name ?? '', b.name ?? ''),
  )
}

/** The entry with the most mentions in the scene, or null for an empty list. */
export function mostMentioned(rows: readonly Appearance[]): Appearance | null {
  return sortRows(rows, 'count-desc')[0] ?? null
}

/** Groups in the type list's order. Entries with no known type form a last group, shown only without a type filter. */
export function groupAppearances(
  rows: readonly Appearance[],
  types: readonly EffectiveType[],
  options: { typeId: string | null; sort: CountSort; uncategorized: string },
): AppearanceGroup[] {
  const groups: AppearanceGroup[] = []
  const knownIds = new Set(types.map(({ entryType }) => entryType.id))
  for (const { entryType } of types) {
    if (options.typeId !== null && entryType.id !== options.typeId) continue
    const members = rows.filter((row) => row.typeId === entryType.id)
    if (members.length === 0) continue
    groups.push({
      key: entryType.id,
      typeName: entryType.name,
      shape: entryType.shape,
      color: entryType.color,
      rows: sortRows(members, options.sort),
    })
  }
  const orphans = rows.filter((row) => row.typeId === null || !knownIds.has(row.typeId))
  if (options.typeId === null && orphans.length > 0) {
    groups.push({
      key: '',
      typeName: options.uncategorized,
      shape: 'circle',
      color: '',
      rows: sortRows(orphans, options.sort),
    })
  }
  return groups
}
