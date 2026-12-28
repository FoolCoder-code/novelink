import { findMentions } from '@/db/mention'
import { currentParagraphRange } from '@/write/currentParagraph'
import type { Anchor } from './anchors'

export interface Span {
  text: string
  start: number
  end: number
  anchor: boolean
  missing: boolean
  /** An empty field, shown by its name. */
  empty?: boolean
  dim?: boolean
}

/** The text split around the caret's paragraph: the lit middle, the dim rest. */
export function dimSpans(text: string, caret: number): Span[] {
  const lit = currentParagraphRange(text, caret)
  const parts = [
    { start: 0, end: lit.start, dim: true },
    { start: lit.start, end: lit.end, dim: false },
    { start: lit.end, end: text.length, dim: true },
  ]
  return parts
    .filter((part) => part.end > part.start)
    .map((part) => ({ text: text.slice(part.start, part.end), ...part, anchor: false, missing: false }))
}

/**
 * Plain runs between the anchors, and one span per anchor. A literal whose text is in `broken` gets its own
 * span, marked missing.
 */
export function spansOf(display: string, anchors: readonly Anchor[], broken: ReadonlySet<string> = new Set()): Span[] {
  const literals = findMentions(display).filter((m) => broken.has(m.raw))
  const out: Span[] = []
  const push = (start: number, end: number, anchor: boolean, missing: boolean) =>
    out.push({ text: display.slice(start, end), start, end, anchor, missing })
  const plain = (start: number, end: number) => {
    let cursor = start
    for (const m of literals) {
      if (m.start < cursor || m.end > end) continue
      if (m.start > cursor) push(cursor, m.start, false, false)
      push(m.start, m.end, false, true)
      cursor = m.end
    }
    if (end > cursor) push(cursor, end, false, false)
  }
  let cursor = 0
  for (const a of anchors) {
    if (a.start > cursor) plain(cursor, a.start)
    push(a.start, a.start + a.length, true, a.missing)
    if (a.empty) out[out.length - 1]!.empty = true
    cursor = a.start + a.length
  }
  if (cursor < display.length) plain(cursor, display.length)
  return out
}

/** A trailing newline needs a glyph, or the mirror is one line short. */
export function mirrorTail(text: string): string {
  return text.endsWith('\n') ? ' ' : ''
}
