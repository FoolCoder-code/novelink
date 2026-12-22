import { nameFinder } from '@/utils/names'

export interface EntryRow {
  id: string
  name: string
  typeId: string
}

export interface EntryHit extends EntryRow {
  /** The primary alias that matched, or null when the name matched. */
  matchedAlias: string | null
}

export interface EntrySearchSource {
  /** Name matches, as the relation picker finds them. */
  nameMatches: (query: string) => Promise<EntryRow[]>
  listEntries: () => Promise<EntryRow[]>
  primaryAlias: (entryId: string) => Promise<string | null>
}

const MAX_HITS = 30
const ALIAS_CHUNK = 16

async function inChunks<T, R>(items: readonly T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = []
  for (let i = 0; i < items.length; i += ALIAS_CHUNK) {
    out.push(...(await Promise.all(items.slice(i, i + ALIAS_CHUNK).map(fn))))
  }
  return out
}

/**
 * Searches entry names, then primary aliases. Resolves null when a newer search started
 * before this one finished, so callers never show a stale list.
 */
export function createEntrySearch(source: EntrySearchSource, onError: (error: unknown) => void) {
  let latest = 0
  let entries: Promise<EntryRow[]> | null = null
  const aliases = new Map<string, Promise<string | null>>()

  function aliasOf(entryId: string): Promise<string | null> {
    let found = aliases.get(entryId)
    if (!found) {
      found = source.primaryAlias(entryId).catch(() => null)
      aliases.set(entryId, found)
    }
    return found
  }

  function allEntries(): Promise<EntryRow[]> {
    entries ??= source.listEntries().catch((error: unknown) => {
      entries = null
      throw error
    })
    return entries
  }

  async function search(rawQuery: string): Promise<EntryHit[] | null> {
    const current = ++latest
    const query = rawQuery.trim()
    if (query === '') return []
    const found = nameFinder(query)

    const named = await source.nameMatches(query)
    if (current !== latest) return null
    const hits: EntryHit[] = named.map((entry) => ({ ...entry, matchedAlias: null }))

    let everyone: EntryRow[] = []
    try {
      everyone = await allEntries()
    } catch (error) {
      onError(error)
    }
    if (current !== latest) return null

    const namedIds = new Set(named.map((entry) => entry.id))
    const others = everyone.filter((entry) => !namedIds.has(entry.id))
    const aliasTexts = await inChunks(others, (entry) => aliasOf(entry.id))
    if (current !== latest) return null

    others.forEach((entry, index) => {
      const alias = aliasTexts[index]
      if (alias && found(alias)) hits.push({ ...entry, matchedAlias: alias })
    })
    return hits.slice(0, MAX_HITS)
  }

  /** Forgets cached entries and aliases. Call when the palette opens, so edits show up. */
  function reset() {
    latest += 1
    entries = null
    aliases.clear()
  }

  return { search, reset }
}
