// Mirrors src-tauri/src/db/mention.rs. Parsing and formatting only; the backend resolves mentions.

/** What a relation mention shows of the holder: what the source calls it, its name number n from 1, or the relation. */
export type AliasPart = 'address' | 'kind' | number

export interface AliasRef {
  head: string
  other: string
  part: AliasPart
}

export interface Mention {
  handle: string
  alias?: AliasRef
  /** The name of one of the entry's fields. Never together with an alias. */
  slot?: string
}

export type MentionError = 'noAt' | 'emptySegment' | 'incompleteAlias' | 'tooManySegments' | 'badIndex' | 'unclosed'

export type ParseResult = { ok: true; mention: Mention } | { ok: false; error: MentionError }

/** ASCII colon and full-width colon both separate segments. */
const SEPARATOR = /[:：]/
/** Either dot starts a field name after a handle. Handles cannot hold one. */
const SLOT_DOT = /[.．]/
const OPENERS = ['{{', '｛｛']
const CLOSERS = ['}}', '｝｝']

/**
 * `{{ann}}` is the entry. `{{ann:friend:bob}}` is what Ann calls Bob: her shared alias for him, or his name.
 * `{{ann:friend:bob:1}}` is the first name Bob goes by on that relation, `{{ann:friend:bob:#}}` the relation's own name. A
 * relation never comes without its other end. The legacy `@holder:kind:other[:idx]` still parses; there an omitted idx
 * means 1. `{{ann.age}}` is the value of Ann's field `age`.
 */
export function parseMention(text: string): ParseResult {
  if (text.startsWith('@')) return fromParts(text.slice(1).split(SEPARATOR), false)
  const open = OPENERS.find((o) => text.startsWith(o))
  if (open === undefined) return { ok: false, error: 'noAt' }
  const close = CLOSERS.find((c) => text.length >= open.length + c.length && text.endsWith(c))
  if (close === undefined) return { ok: false, error: 'unclosed' }
  const body = text.slice(open.length, text.length - close.length)
  return slotOf(body) ?? fromParts(body.split(SEPARATOR), true)
}

/** `ann.age`: a dot before any colon ends the handle. The field name runs to the closer, dots and colons included. */
function slotOf(body: string): ParseResult | null {
  const dot = body.search(SLOT_DOT)
  if (dot < 0 || SEPARATOR.test(body.slice(0, dot))) return null
  const handle = body.slice(0, dot)
  const slot = body.slice(dot + 1)
  if (handle === '' || slot === '') return { ok: false, error: 'emptySegment' }
  return { ok: true, mention: { handle, slot } }
}

function fromParts(parts: string[], braced: boolean): ParseResult {
  if (parts.some((p) => p === '')) return { ok: false, error: 'emptySegment' }
  if (parts.length === 1) return { ok: true, mention: { handle: parts[0] } }
  if (parts.length === 2) return { ok: false, error: 'incompleteAlias' }
  if (parts.length > 4) return { ok: false, error: 'tooManySegments' }
  const [first, head, last, partText] = parts
  const part = partText === undefined ? (braced ? 'address' : 1) : parsePart(partText, braced)
  if (part === null) return { ok: false, error: 'badIndex' }
  const [handle, other] = braced ? [last, first] : [first, last]
  return { ok: true, mention: { handle, alias: { head, other, part } } }
}

/** `#` names the relation; otherwise an index from 1. A braced literal takes either width of both. */
function parsePart(s: string, braced: boolean): AliasPart | null {
  if (braced && (s === '#' || s === '＃')) return 'kind'
  const digits = braced ? toHalfWidth(s) : s
  if (!/^[0-9]+$/.test(digits)) return null
  const n = Number(digits)
  return n >= 1 ? n : null
}

/** Full-width digits as ASCII ones. */
export function toHalfWidth(s: string): string {
  return s.replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0))
}

/**
 * Canonical braced text. Without `idx` it is what the source calls the holder; `#` is the relation. `head` and `other` go
 * together.
 */
export function formatMention(m: { handle: string; head?: string; other?: string; idx?: number | '#' }): string {
  const hasHead = m.head !== undefined
  if (hasHead !== (m.other !== undefined)) throw new RangeError('head and other must be given together')
  if (m.idx !== undefined && !hasHead) throw new RangeError('idx needs head and other')
  if (!hasHead) return `{{${m.handle}}}`
  let idx = ''
  if (m.idx !== undefined) {
    if (m.idx !== '#' && (!Number.isInteger(m.idx) || m.idx < 1)) throw new RangeError('idx must be an integer >= 1')
    idx = `:${m.idx}`
  }
  return `{{${m.other}:${m.head}:${m.handle}${idx}}}`
}

/** Characters that end a handle. Colons are separators, so they are listed apart. */
const PUNCT = '\\s@、，,。！!？?；;（）()\\[\\]{}"“”\'‘’<>「」'
const SEPARATOR_CLASS = '[:：]'
/** Brace literal body: no brace and no stored-token marker. Each opener and closer may use either width. */
const BRACED = '(?:\\{\\{|｛｛)[^{}｛｝\uE000\uE001]*(?:\\}\\}|｝｝)'
const TOKEN_RE = new RegExp(`(?<![\\p{L}\\p{N}_])@[^${PUNCT}:：]+(?:${SEPARATOR_CLASS}[^${PUNCT}:：]+)*|${BRACED}`, 'gu')
/** Latin letters and digits mark an address like `mail@`. Chinese has no spaces, so its characters do not. A Chinese keyboard types `＠`. */
const AT_RE = /(?<![\p{Script=Latin}\p{N}_])[@＠]$/u
const BRACE_TRIGGER_RE = /(?:\{\{|｛｛)([^{}｛｝]*)$/u
const CLOSE_AFTER_RE = /^(?:\}\}|｝｝)/

export interface MentionSpan {
  start: number
  end: number
  raw: string
}

/** Every mention literal in the text, in order. Trailing colons are not part of a legacy token. */
export function findMentions(text: string): MentionSpan[] {
  return [...text.matchAll(TOKEN_RE)].map((m) => ({ start: m.index, end: m.index + m[0].length, raw: m[0] }))
}

/**
 * The mention the caret is typing, from its opener (`start`) to the caret (`end`), or past a closing pair right
 * after the caret. `at` is a just-typed `@` or `＠`, kept in `char`. `entry` is the name being typed, `key` the source and the kind so far,
 * `value` the complete key with the index typed, `slot` the field name typed after the entry and a dot.
 */
export type MentionTrigger =
  | { start: number; end: number; stage: 'at'; char: string }
  | { start: number; end: number; stage: 'entry'; query: string }
  | { start: number; end: number; stage: 'key'; handle: string; query: string }
  | { start: number; end: number; stage: 'value'; handle: string; key: string; idx: string }
  | { start: number; end: number; stage: 'slot'; handle: string; query: string }

const SEPARATOR_RE = /[:：]/

/** Null when the caret is not inside a mention being typed, or the text after the source has too many segments. */
export function mentionTriggerAt(text: string, caret: number): MentionTrigger | null {
  const before = text.slice(0, caret)
  if (AT_RE.test(before)) return { start: caret - 1, end: caret, stage: 'at', char: before.slice(-1) }
  const m = BRACE_TRIGGER_RE.exec(before)
  if (!m) return null
  const start = caret - m[0].length
  const end = caret + (CLOSE_AFTER_RE.test(text.slice(caret)) ? 2 : 0)
  const parts = m[1].split(SEPARATOR_RE)
  const dot = parts[0].search(SLOT_DOT)
  if (dot === 0) return null
  if (dot > 0) return { start, end, stage: 'slot', handle: parts[0].slice(0, dot), query: m[1].slice(dot + 1) }
  if (parts.length === 1) return { start, end, stage: 'entry', query: parts[0] }
  if (parts[0] === '') return null
  if (parts.length <= 3) return { start, end, stage: 'key', handle: parts[0], query: parts.slice(1).join(':') }
  const [source, head, holder, idx] = parts
  if (parts.length > 4 || head === '' || holder === '' || !/^(?:[0-9０-９]*|[#＃])$/.test(idx)) return null
  return { start, end, stage: 'value', handle: holder, key: `${head}:${source}`, idx }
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
