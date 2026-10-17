// Mirrors src-tauri/src/db/mention.rs. Parsing and formatting only; the backend resolves mentions.

export interface AliasRef {
  head: string
  other: string
  /** One-based. Omitted in text means 1. */
  idx: number
}

export interface Mention {
  handle: string
  alias?: AliasRef
}

export type MentionError = 'noAt' | 'emptySegment' | 'incompleteAlias' | 'tooManySegments' | 'badIndex'

export type ParseResult = { ok: true; mention: Mention } | { ok: false; error: MentionError }

/** ASCII colon and full-width colon both separate segments. */
const SEPARATOR = /[:：]/

export function parseMention(text: string): ParseResult {
  if (!text.startsWith('@')) return { ok: false, error: 'noAt' }
  const parts = text.slice(1).split(SEPARATOR)
  if (parts.some((p) => p === '')) return { ok: false, error: 'emptySegment' }
  if (parts.length === 1) return { ok: true, mention: { handle: parts[0] } }
  if (parts.length === 2) return { ok: false, error: 'incompleteAlias' }
  if (parts.length > 4) return { ok: false, error: 'tooManySegments' }
  const [handle, head, other, idxText] = parts
  const idx = idxText === undefined ? 1 : parseIdx(idxText)
  if (idx === null) return { ok: false, error: 'badIndex' }
  return { ok: true, mention: { handle, alias: { head, other, idx } } }
}

/** ASCII digits only, at least 1. */
function parseIdx(s: string): number | null {
  if (!/^[0-9]+$/.test(s)) return null
  const n = Number(s)
  return n >= 1 ? n : null
}

/**
 * Canonical text. `idx` is written only when it is not 1. `head` and `other` go together.
 */
export function formatMention(m: { handle: string; head?: string; other?: string; idx?: number }): string {
  const hasHead = m.head !== undefined
  if (hasHead !== (m.other !== undefined)) throw new RangeError('head and other must be given together')
  if (m.idx !== undefined && !hasHead) throw new RangeError('idx needs head and other')
  let out = `@${m.handle}`
  if (hasHead) out += `:${m.head}:${m.other}`
  if (m.idx !== undefined && m.idx !== 1) {
    if (!Number.isInteger(m.idx) || m.idx < 1) throw new RangeError('idx must be an integer >= 1')
    out += `:${m.idx}`
  }
  return out
}
