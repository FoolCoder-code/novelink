/**
 * Anchor model for the mention editor. Stored text keeps each mention as a private-use token.
 * The editor edits display text and keeps anchors over the mention ranges.
 *
 * Composition: call applyEdit on `input` outside composition and on `compositionend` only.
 * Undo: a browser undo is a plain edit. If it touches an anchor, the anchor becomes plain text.
 */

import type { RelationRef } from '@/api/mention'

export interface MentionRef {
  entryId: string
  /** An alias value the entry holds, by its id. Omitted means the entry itself. */
  aliasValueId?: string
  /** A part of a relation the entry holds. Never together with an alias value. */
  relation?: RelationRef
  /** One of the entry's fields, whose value the mention shows. Never together with the other two. */
  slotId?: string
}

export interface ResolvedMention {
  status: 'ok' | 'entryMissing' | 'aliasMissing' | 'relationMissing' | 'slotMissing'
  displayText: string
  handle: string
  name: string
  typeId: string
  entryId: string
  /** A field with no value: `displayText` is the field's name. */
  empty?: boolean
}

/** Keyed by {@link refKey}. A key that is absent means not resolved yet. */
export type ResolvedMap = Readonly<Record<string, ResolvedMention>>

export interface Anchor {
  start: number
  length: number
  ref: MentionRef
  /** The reference is gone. The text is a placeholder or the last known name. */
  missing: boolean
  /** A field with no value. The text is the field's name. */
  empty?: boolean
}

export interface AnchoredText {
  display: string
  anchors: Anchor[]
}

export interface Placeholders {
  pending: string
  entryMissing: string
  aliasMissing: string
  relationMissing: string
  slotMissing: string
  /** Shown in place of a field's name: for an empty field, or one whose kind links do not show. Unset shows the name. */
  emptySlot?: string
}

export const DEFAULT_PLACEHOLDERS: Placeholders = {
  pending: '〔解析中〕',
  entryMissing: '〔已刪除條目〕',
  aliasMissing: '〔已刪除別名〕',
  relationMissing: '〔已刪除關係〕',
  slotMissing: '〔已刪除欄位〕',
}

export interface Edit {
  start: number
  oldEnd: number
  newEnd: number
}

const OPEN = ''
const CLOSE = ''
const STRAY = /[]/g
const TOKEN = /([^]*)|[]/g
const ENTRY_BODY = /^e:([^:]+)$/
const ALIAS_BODY = /^a:([^:]+):([^:]+)$/
const RELATION_BODY = /^([nk]):([^:]+):([^:]+)$/
const SLOT_BODY = /^s:([^:]+):([^:]+)$/

function isId(s: string): boolean {
  return s.length > 0 && !/[:]/.test(s)
}

/** Canonical token body: `e:<entryId>`, `a:<entryId>:<aliasValueId>`, `n:` or `k:<entryId>:<relationId>`, or `s:<entryId>:<slotId>`. */
export function refKey(ref: MentionRef): string {
  const { entryId, aliasValueId, relation, slotId } = ref
  const ids = [entryId, aliasValueId, relation?.id, slotId].filter((id): id is string => id !== undefined)
  if (ids.some((id) => !isId(id))) {
    throw new RangeError('mention ids must be non-empty and free of colons and private-use characters')
  }
  if (slotId !== undefined) return `s:${entryId}:${slotId}`
  if (relation) return `${relation.part === 'target' ? 'n' : 'k'}:${entryId}:${relation.id}`
  return aliasValueId === undefined ? `e:${entryId}` : `a:${entryId}:${aliasValueId}`
}

function parseBody(body: string): MentionRef | null {
  const entry = ENTRY_BODY.exec(body)
  if (entry) return { entryId: entry[1] }
  const alias = ALIAS_BODY.exec(body)
  if (alias) return { entryId: alias[1], aliasValueId: alias[2] }
  const relation = RELATION_BODY.exec(body)
  if (relation) return { entryId: relation[2], relation: { id: relation[3], part: relation[1] === 'n' ? 'target' : 'kind' } }
  const slot = SLOT_BODY.exec(body)
  if (slot) return { entryId: slot[1], slotId: slot[2] }
  return null
}

/** Removes private-use characters. Users never type them, so a stray one is plain noise. */
export function stripStray(text: string): string {
  return text.replace(STRAY, '')
}

/** Distinct valid refs stored in the text, in order of first appearance. */
export function mentionRefs(stored: string): MentionRef[] {
  const seen = new Set<string>()
  const out: MentionRef[] = []
  for (const m of stored.matchAll(TOKEN)) {
    const ref = m[1] === undefined ? null : parseBody(m[1])
    if (!ref || seen.has(refKey(ref))) continue
    seen.add(refKey(ref))
    out.push(ref)
  }
  return out
}

function shownText(r: ResolvedMention, p: Placeholders): string {
  if (r.status === 'entryMissing') return r.displayText || p.entryMissing
  if (r.status === 'aliasMissing') return r.displayText || p.aliasMissing
  if (r.status === 'relationMissing') return r.displayText || p.relationMissing
  if (r.status === 'slotMissing') return r.displayText ? (p.emptySlot ?? r.displayText) : p.slotMissing
  if (r.empty) return p.emptySlot ?? r.displayText
  return r.displayText || r.name || p.pending
}

/**
 * Display text and anchors for a stored string. A token that does not parse shows its body as plain text.
 * Legacy literal `@handle` text stays plain.
 */
export function fromStored(
  stored: string,
  resolved: ResolvedMap = {},
  placeholders: Placeholders = DEFAULT_PLACEHOLDERS,
): AnchoredText {
  let display = ''
  const anchors: Anchor[] = []
  let cursor = 0
  for (const m of stored.matchAll(TOKEN)) {
    const at = m.index ?? 0
    display += stripStray(stored.slice(cursor, at))
    cursor = at + m[0].length
    if (m[1] === undefined) continue
    const ref = parseBody(m[1])
    if (!ref) {
      display += m[1]
      continue
    }
    const r: ResolvedMention | undefined = resolved[refKey(ref)]
    const text = r ? shownText(r, placeholders) : placeholders.pending
    const missing = r !== undefined && r.status !== 'ok'
    anchors.push({ start: display.length, length: text.length, ref, missing, ...(r?.empty && !missing && { empty: true }) })
    display += text
  }
  display += stripStray(stored.slice(cursor))
  return { display, anchors }
}

/** Stored text for a display string and its anchors. Stray private-use characters are removed. */
export function toStored(display: string, anchors: readonly Anchor[]): string {
  let out = ''
  let cursor = 0
  for (const a of [...anchors].sort((x, y) => x.start - y.start)) {
    out += stripStray(display.slice(cursor, a.start)) + OPEN + refKey(a.ref) + CLOSE
    cursor = a.start + a.length
  }
  return out + stripStray(display.slice(cursor))
}

/** Caret hint for a one-character-run edit: the edit must end at the caret. Null when the hint does not fit. */
function caretEdit(before: string, after: string, caret: number): Edit | null {
  const grew = after.length - before.length
  if (grew > 0) {
    const at = caret - grew
    if (at < 0 || after.slice(0, at) !== before.slice(0, at) || after.slice(caret) !== before.slice(at)) return null
    return { start: at, oldEnd: at, newEnd: caret }
  }
  if (grew < 0) {
    const cut = -grew
    if (after.slice(0, caret) !== before.slice(0, caret) || after.slice(caret) !== before.slice(caret + cut)) return null
    return { start: caret, oldEnd: caret + cut, newEnd: caret }
  }
  return null
}

/**
 * The one range that changed between two strings. The caret hint picks the position when the text repeats,
 * for example `林默林` typed next to a `林默` anchor.
 */
export function diffEdit(before: string, after: string, caret?: number): Edit {
  const hinted = caret === undefined ? null : caretEdit(before, after, caret)
  if (hinted) return hinted
  const max = Math.min(before.length, after.length)
  let head = 0
  while (head < max && before[head] === after[head]) head++
  let tail = 0
  while (tail < max - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++
  return { start: head, oldEnd: before.length - tail, newEnd: after.length - tail }
}

function placeAnchor(anchors: Anchor[], anchor: Anchor): Anchor[] {
  const at = anchors.findIndex((a) => a.start >= anchor.start)
  return at < 0 ? [...anchors, anchor] : [...anchors.slice(0, at), anchor, ...anchors.slice(at)]
}

/**
 * Replaces one range. Anchors the range touches are dropped, except `keep`, which the caller handles.
 * Anchors after the range shift.
 */
function splice(model: AnchoredText, edit: Edit, text: string, keep = -1): AnchoredText {
  const delta = text.length - (edit.oldEnd - edit.start)
  const anchors: Anchor[] = []
  model.anchors.forEach((a, i) => {
    if (i === keep) return
    if (a.start < edit.oldEnd && edit.start < a.start + a.length) return
    anchors.push(a.start >= edit.oldEnd ? { ...a, start: a.start + delta } : a)
  })
  const display = model.display.slice(0, edit.start) + text + model.display.slice(edit.oldEnd)
  return { display, anchors }
}

/** Folds the textarea's new value into the model. Anchors the edit touches become plain text. */
export function applyEdit(model: AnchoredText, newDisplay: string, caret?: number): AnchoredText {
  const clean = stripStray(newDisplay)
  const cleanCaret = caret === undefined ? undefined : stripStray(newDisplay.slice(0, caret)).length
  const edit = diffEdit(model.display, clean, cleanCaret)
  if (edit.start === edit.oldEnd && edit.start === edit.newEnd) return model
  return splice(model, edit, clean.slice(edit.start, edit.newEnd))
}

/** Replaces the range with a mention. The new anchor covers the inserted text. */
export function insertMention(
  model: AnchoredText,
  range: { start: number; end: number },
  ref: MentionRef,
  displayText: string,
): AnchoredText {
  const text = stripStray(displayText)
  if (text === '') throw new RangeError('mention text must not be empty')
  if (range.start < 0 || range.end < range.start || range.end > model.display.length) {
    throw new RangeError('mention range is outside the text')
  }
  const next = splice(model, { start: range.start, oldEnd: range.end, newEnd: range.start + text.length }, text)
  const anchor: Anchor = { start: range.start, length: text.length, ref, missing: false }
  return { display: next.display, anchors: placeAnchor(next.anchors, anchor) }
}

/** Points the anchor at another reference and its text. Used for the alias choice and for relabeling. */
export function retargetAnchor(
  model: AnchoredText,
  index: number,
  ref: MentionRef,
  displayText: string,
  missing = false,
): AnchoredText {
  const a = model.anchors[index]
  if (!a) throw new RangeError('no anchor at this index')
  const text = stripStray(displayText)
  if (text === '') throw new RangeError('mention text must not be empty')
  const edit: Edit = { start: a.start, oldEnd: a.start + a.length, newEnd: a.start + text.length }
  const next = splice(model, edit, text, index)
  const anchor: Anchor = { start: a.start, length: text.length, ref, missing }
  return { display: next.display, anchors: placeAnchor(next.anchors, anchor) }
}

/** Refreshes anchor text from resolutions. Anchors without a resolution keep their text. */
export function relabelAnchors(
  model: AnchoredText,
  resolved: ResolvedMap,
  placeholders: Placeholders = DEFAULT_PLACEHOLDERS,
): AnchoredText {
  let next = model
  model.anchors.forEach((a, i) => {
    const r: ResolvedMention | undefined = resolved[refKey(a.ref)]
    if (!r) return
    const cur = next.anchors[i]
    const text = shownText(r, placeholders)
    const missing = r.status !== 'ok'
    if (text === next.display.slice(cur.start, cur.start + cur.length) && missing === cur.missing) return
    next = retargetAnchor(next, i, a.ref, text, missing)
  })
  return next
}

/** Index of the anchor covering the offset (start inclusive, end exclusive), or -1. */
export function anchorAt(model: AnchoredText, offset: number): number {
  return model.anchors.findIndex((a) => a.start <= offset && offset < a.start + a.length)
}

/** Unresolved and removed mentions count as no text, so a placeholder never adds words. */
export const COUNT_PLACEHOLDERS: Placeholders = { pending: '', entryMissing: '', aliasMissing: '', relationMissing: '', slotMissing: '', emptySlot: '' }

/** Text a word counter should see: each mention counts as its displayed text. */
export function countableText(
  stored: string,
  resolved: ResolvedMap = {},
  placeholders: Placeholders = DEFAULT_PLACEHOLDERS,
): string {
  return fromStored(stored, resolved, placeholders).display
}

/** Offset in the new text after an edit. Positions inside the replaced range move to its end. */
export function mapOffset(edit: Edit, pos: number): number {
  if (pos <= edit.start) return pos
  if (pos >= edit.oldEnd) return pos + (edit.newEnd - edit.oldEnd)
  return edit.newEnd
}

/** Text runs and valid tokens of a stored string. Runs and tokens alternate, and the list starts and ends with a run. */
export type StoredPart = { text: string } | { ref: MentionRef }

export function storedParts(stored: string): StoredPart[] {
  const out: StoredPart[] = []
  let text = ''
  let cursor = 0
  for (const m of stored.matchAll(TOKEN)) {
    const at = m.index ?? 0
    text += stripStray(stored.slice(cursor, at))
    cursor = at + m[0].length
    if (m[1] === undefined) continue
    const ref = parseBody(m[1])
    if (!ref) {
      text += m[1]
      continue
    }
    out.push({ text }, { ref })
    text = ''
  }
  out.push({ text: text + stripStray(stored.slice(cursor)) })
  return out
}

/** Points the token at `index` (counted as in {@link fromStored}) at another reference. */
export function replaceToken(stored: string, index: number, ref: MentionRef): string {
  let seen = -1
  return stored.replace(TOKEN, (whole: string, body?: string) => {
    if (body === undefined || !parseBody(body)) return whole
    seen++
    return seen === index ? OPEN + refKey(ref) + CLOSE : whole
  })
}
