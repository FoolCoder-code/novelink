import type { EntrySummary } from '@/api/summary'
import type { DerivedAlias } from '@/api/timeline'
import type { MentionRef } from './anchors'
import { literalOf } from './literal'

/** The stage that follows a picked item. Keys come after an entry; values come after a key. */
export type Next = { stage: 'keys'; handle: string; ref: MentionRef } | { stage: 'values'; handle: string; key: string }

export interface PickItem {
  key: string
  label: string
  detail: string
  /** Literal text that replaces the trigger. */
  text: string
  /** Choosing the item without `next` finishes the mention as an anchor on this reference. */
  ref?: MentionRef
  next?: Next
}

/** The relation key `head:otherHandle` that names an alias. */
export function aliasKey(alias: DerivedAlias): string {
  return `${alias.head}:${alias.otherHandle}`
}

/** The alias whose key equals `key`, compared without case. */
export function aliasByKey(aliases: readonly DerivedAlias[], key: string): DerivedAlias | undefined {
  return aliases.find((a) => a.aliasesEnabled && aliasKey(a).toLowerCase() === key.toLowerCase())
}

/** Stage one: entries whose name or handle contains the query. */
export function entryItems(list: readonly EntrySummary[], query: string): PickItem[] {
  const q = query.trim().toLowerCase()
  return list
    .filter((s) => s.handle && (s.name.toLowerCase().includes(q) || s.handle.toLowerCase().includes(q)))
    .map(
      (s): PickItem => ({
        key: s.id,
        label: s.name,
        detail: literalOf(s.handle),
        text: literalOf(s.handle),
        ref: { entryId: s.id },
        next: { stage: 'keys', handle: s.handle, ref: { entryId: s.id } },
      }),
    )
}

/** Stage two: the entry's own handle first, then its alias keys that start with the query. */
export function keyItems(
  entryId: string,
  handle: string,
  aliases: readonly DerivedAlias[],
  query: string,
  primary: string,
): PickItem[] {
  const live = aliases.filter((a) => a.aliasesEnabled)
  if (live.length === 0) return []
  const q = query.toLowerCase()
  const keys = live.flatMap((a): PickItem[] => {
    const key = aliasKey(a)
    if (!key.toLowerCase().startsWith(q)) return []
    return [
      {
        key,
        label: key,
        detail: a.values.map((v) => v.text).join('、'),
        text: `@${handle}:${key}:`,
        next: { stage: 'values', handle, key },
      },
    ]
  })
  const self: PickItem = { key: 'self', label: literalOf(handle), detail: primary, text: literalOf(handle), ref: { entryId } }
  return [self, ...keys]
}

/** Stage three: each value of the alias, numbered from one, whose number starts with the query. */
export function valueItems(
  entryId: string,
  handle: string,
  alias: DerivedAlias | undefined,
  idxQuery: string,
): PickItem[] {
  if (!alias) return []
  return alias.values.flatMap((v, i): PickItem[] => {
    const idx = i + 1
    if (!v.text.trim() || !String(idx).startsWith(idxQuery)) return []
    return [
      {
        key: v.id,
        label: v.text,
        detail: String(idx),
        text: literalOf(handle, { head: alias.head, other: alias.otherHandle, idx }),
        ref: { entryId, aliasValueId: v.id },
      },
    ]
  })
}
