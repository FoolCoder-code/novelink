import { currentParagraphRange } from '@/write/currentParagraph'
import type { Anchor } from './anchors'

export interface Span {
  text: string
  start: number
  end: number
  anchor: boolean
  missing: boolean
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

/** Plain runs between the anchors, and one span per anchor. */
export function spansOf(display: string, anchors: readonly Anchor[]): Span[] {
  const out: Span[] = []
  const plain = (start: number, end: number) => ({
    text: display.slice(start, end),
    start,
    end,
    anchor: false,
    missing: false,
  })
  let cursor = 0
  for (const a of anchors) {
    if (a.start > cursor) out.push(plain(cursor, a.start))
    out.push({
      text: display.slice(a.start, a.start + a.length),
      start: a.start,
      end: a.start + a.length,
      anchor: true,
      missing: a.missing,
    })
    cursor = a.start + a.length
  }
  if (cursor < display.length) out.push(plain(cursor, display.length))
  return out
}

/** A trailing newline needs a glyph, or the mirror is one line short. */
export function mirrorTail(text: string): string {
  return text.endsWith('\n') ? ' ' : ''
}
