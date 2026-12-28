import { compareNames, nameFinder } from '@/utils/names'
import type { EntrySummary } from '@/api/summary'
import type { DerivedAlias } from '@/api/timeline'
import type { Slot } from '@/api/world'
import { refKey, type MentionRef, type ResolvedMap } from './anchors'
import { toHalfWidth } from '@/db/mention'
import { literalOf } from './literal'

/** The stage that follows a picked item. Keys and slots come after the source entry; values come after a key. */
export type Next =
  | { stage: 'entries' }
  | { stage: 'keys'; handle: string; ref: MentionRef }
  | { stage: 'values'; handle: string; key: string }
  | { stage: 'slots'; handle: string }

export interface PickItem {
  key: string
  label: string
  detail: string
  /** Literal text that replaces the trigger. Without a `ref` it is open: its text ends before the closing pair. */
  text: string
  /** Choosing the item finishes the mention as an anchor on this reference. */
  ref?: MentionRef
  /** What follows: at once without a `ref`, else only when a colon or a dot asks for it. */
  next?: Next
  /** Shown once in the status bar when the item is picked. */
  notice?: string
}

/** A relation that names its source entry: `{{source:kind:holder:idx}}`, held as an alias by `holder`. */
export interface KindLink {
  /** Handle and name of the holder, the entry at the other end of the relation. */
  holder: string
  name: string
  alias: DerivedAlias
}

/** With its aliases off, a relation still gives its own name and that of its other end. */
function shownValues(alias: DerivedAlias) {
  return alias.aliasesEnabled ? alias.values : []
}

/** The relation key `head:otherHandle` that names an alias. */
export function aliasKey(alias: DerivedAlias): string {
  return `${alias.head}:${alias.otherHandle}`
}

/** The relation whose key equals `key`, compared without case. */
export function linkByKey(aliases: readonly DerivedAlias[], key: string): DerivedAlias | undefined {
  return aliases.find((a) => aliasKey(a).toLowerCase() === key.toLowerCase())
}

/** Stage one: entries whose name or handle contains the query. */
export function entryItems(list: readonly EntrySummary[], query: string): PickItem[] {
  const found = nameFinder(query)
  return list
    .filter((s) => s.handle && found(s.name, s.handle))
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

/** Stage two: the entry itself first, then each relation kind and holder whose key starts with the query. */
export function keyItems(
  entryId: string,
  handle: string,
  links: readonly KindLink[],
  query: string,
  primary: string,
): PickItem[] {
  if (links.length === 0) return []
  const q = query.toLowerCase()
  // Relations with the same entry stay together, as in the relations table.
  const sorted = [...links].sort((a, b) => compareNames(a.name, b.name) || a.holder.localeCompare(b.holder) || compareNames(a.alias.head, b.alias.head))
  const keys = sorted.flatMap((link): PickItem[] => {
    const key = `${link.alias.head}:${link.holder}`
    if (!key.toLowerCase().startsWith(q)) return []
    return [
      {
        key,
        label: key,
        detail: [link.name, ...shownValues(link.alias).map((v) => v.text)].join('、'),
        text: `{{${handle}:${key}:}}`,
        next: { stage: 'values', handle: link.holder, key: aliasKey(link.alias) },
      },
    ]
  })
  const self: PickItem = { key: 'self', label: literalOf(handle), detail: primary, text: literalOf(handle), ref: { entryId } }
  return [self, ...keys]
}

/**
 * Stage three: what the relation can show. A relation with names offers each name the holder goes by on it, numbered from
 * one; without any it offers what the source calls the holder (its shared alias, or the holder's name) instead. The
 * relation itself comes last under `#`. A typed number keeps the names it starts; a typed `#` keeps the relation.
 */
export function valueItems(
  holder: { id: string; handle: string; name: string },
  alias: DerivedAlias | undefined,
  idxQuery: string,
  words: { target: string; shared: string; kind: string },
  shared: string | null = null,
): PickItem[] {
  if (!alias) return []
  const path = `${alias.otherHandle}:${alias.head}:${holder.handle}`
  const part = (part: 'target' | 'kind') => ({ entryId: holder.id, relation: { id: alias.relationId, part } })
  const address: PickItem = {
    key: 'target',
    label: shared ?? holder.name,
    detail: shared ? words.shared : words.target,
    text: `{{${path}}}`,
    ref: part('target'),
  }
  const kind: PickItem = { key: 'kind', label: alias.head, detail: `# ${words.kind}`, text: `{{${path}:#}}`, ref: part('kind') }
  const query = toHalfWidth(idxQuery)
  if (query === '#' || query === '＃') return [kind]
  const values = shownValues(alias).flatMap((v, i): PickItem[] => {
    const idx = i + 1
    if (!v.text.trim() || !String(idx).startsWith(query)) return []
    return [
      {
        key: v.id,
        label: v.text,
        detail: String(idx),
        text: literalOf(holder.handle, { head: alias.head, other: alias.otherHandle, idx }),
        ref: { entryId: holder.id, aliasValueId: v.id },
      },
    ]
  })
  if (query !== '') return values
  // With names of its own, a relation offers them and not the shared alias (author, 2026-12-23).
  const named = shownValues(alias).some((v) => v.text.trim())
  return named ? [...values, kind] : [address, kind]
}

/**
 * After the entry and a dot: its fields whose name holds the query, each with the value a link would show. A field whose
 * kind links cannot show yet still links, and says so when picked.
 */
export function slotItems(
  entry: { id: string; handle: string },
  slots: readonly Pick<Slot, 'id' | 'name'>[],
  resolved: ResolvedMap,
  query: string,
  words: { empty: string; unsupported: string; notice: string },
): PickItem[] {
  const found = nameFinder(query)
  return slots
    .filter((slot) => found(slot.name))
    .map((slot): PickItem => {
      const ref = { entryId: entry.id, slotId: slot.id }
      const r = resolved[refKey(ref)]
      const item = { key: slot.id, label: slot.name, text: `{{${entry.handle}.${slot.name}}}`, ref }
      if (r?.status !== 'ok') return { ...item, detail: words.unsupported, notice: words.notice }
      return { ...item, detail: r.empty ? words.empty : r.displayText }
    })
}
