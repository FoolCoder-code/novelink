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

/** Characters that end a handle. Colons are separators, so they are listed apart. */
const PUNCT = '\\s@、，,。！!？?；;（）()\\[\\]{}"“”\'‘’<>「」'
const SEPARATOR_CLASS = '[:：]'
const TOKEN_RE = new RegExp(`(?<![\\p{L}\\p{N}_])@[^${PUNCT}:：]+(?:${SEPARATOR_CLASS}[^${PUNCT}:：]+)*`, 'gu')
const TRIGGER_RE = new RegExp(`(?<![\\p{L}\\p{N}_])@([^${PUNCT}:：]*)(?:${SEPARATOR_CLASS}([^${PUNCT}]*))?$`, 'u')

export interface MentionSpan {
  start: number
  end: number
  raw: string
}

/** Every `@...` token in the text, in order. Trailing colons are not part of a token. */
export function findMentions(text: string): MentionSpan[] {
  return [...text.matchAll(TOKEN_RE)].map((m) => ({ start: m.index, end: m.index + m[0].length, raw: m[0] }))
}

/**
 * The mention the caret is typing. `handle` is null while typing the handle itself,
 * and set once a colon follows it, when `query` is the alias key typed so far.
 */
export type MentionTrigger =
  | { start: number; handle: null; query: string }
  | { start: number; handle: string; query: string }

/** Null when the caret is not inside a mention being typed, or the alias has too many colons. */
export function mentionTriggerAt(text: string, caret: number): MentionTrigger | null {
  const m = TRIGGER_RE.exec(text.slice(0, caret))
  if (!m) return null
  const start = caret - m[0].length
  const [, handle, aliasQuery] = m
  if (aliasQuery === undefined) return { start, handle: null, query: handle }
  if (handle === '' || aliasQuery.split(/[:：]/).length > 2) return null
  return { start, handle, query: aliasQuery }
}

/** Replaces the typed trigger (from its `@` up to the caret) and returns the new text and caret. */
export function spliceMention(
  text: string,
  trigger: MentionTrigger,
  caret: number,
  replacement: string,
): { text: string; caret: number } {
  const next = text.slice(0, trigger.start) + replacement + text.slice(caret)
  return { text: next, caret: trigger.start + replacement.length }
}

export type TokenState = 'pending' | 'resolved' | 'broken'

export interface TextSegment {
  text: string
  /** Set for a mention token, so the mirror can style it. */
  token?: { raw: string; state: TokenState }
}

/** Splits the text into plain runs and mention tokens for the editor's highlight mirror. */
export function highlightSegments(text: string, stateOf: (raw: string) => TokenState): TextSegment[] {
  const out: TextSegment[] = []
  let cursor = 0
  for (const span of findMentions(text)) {
    if (span.start > cursor) out.push({ text: text.slice(cursor, span.start) })
    out.push({ text: span.raw, token: { raw: span.raw, state: stateOf(span.raw) } })
    cursor = span.end
  }
  if (cursor < text.length) out.push({ text: text.slice(cursor) })
  return out
}
