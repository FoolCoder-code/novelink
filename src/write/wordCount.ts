/**
 * Counts for manuscript text, taken from the countable form (mentions already resolved to their
 * display text). Two figures are kept:
 *
 * - `withoutPunct`: each CJK ideograph, kana or hangul character counts 1. Each run of other
 *   letters and digits counts 1; apostrophes and hyphens inside a run do not split it. Whitespace
 *   and punctuation count 0.
 * - `withPunct`: each non-whitespace grapheme cluster counts 1, so punctuation and symbols count,
 *   and Latin words count per letter.
 */

export interface TextCounts {
  withPunct: number
  withoutPunct: number
}

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}々〇ー]/u
const CJK_CHAR = new RegExp(CJK.source, 'gu')
const WORD_CHAR = `(?!${CJK.source})[\\p{L}\\p{N}]`
const WORD_OR_MARK = `(?:${WORD_CHAR}|\\p{M})`
const CONNECTOR = "['’\\-‐‑]"
const LATIN_RUN = new RegExp(
  `${WORD_CHAR}${WORD_OR_MARK}*(?:${CONNECTOR}${WORD_CHAR}${WORD_OR_MARK}*)*`,
  'gu',
)
const BLANK = /^[\s\p{C}]+$/u
const EXTEND = /[\p{M}‍\u{1F3FB}-\u{1F3FF}]/u

interface SegmenterLike {
  segment(text: string): Iterable<{ segment: string }>
}

type SegmenterCtor = new (locale?: string, options?: { granularity: 'grapheme' }) => SegmenterLike

/** Grapheme clusters, from `Intl.Segmenter` when the runtime has it. */
export function splitGraphemes(text: string): string[] {
  const Segmenter = (Intl as unknown as { Segmenter?: SegmenterCtor }).Segmenter
  if (!Segmenter) return splitGraphemesFallback(text)
  return Array.from(new Segmenter(undefined, { granularity: 'grapheme' }).segment(text), (s) => s.segment)
}

/** An approximation for runtimes without `Intl.Segmenter`: marks, skin tones and ZWJ sequences join. */
export function splitGraphemesFallback(text: string): string[] {
  const out: string[] = []
  let joinNext = false
  for (const ch of text) {
    if (out.length > 0 && (joinNext || EXTEND.test(ch))) out[out.length - 1] += ch
    else out.push(ch)
    joinNext = ch === '‍'
  }
  return out
}

export function countWithoutPunct(text: string): number {
  return (text.match(CJK_CHAR)?.length ?? 0) + (text.match(LATIN_RUN)?.length ?? 0)
}

export function countText(text: string): TextCounts {
  const withPunct = splitGraphemes(text).filter((g) => !BLANK.test(g)).length
  return { withPunct, withoutPunct: countWithoutPunct(text) }
}
