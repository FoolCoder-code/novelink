// Mirrors src-tauri/src/db/handle.rs for friendlier client checks. The backend stays the authority.

import { labelNow } from '@/i18n/label'

export const MAX_HANDLE_GRAPHEMES = 40
export const MAX_KEY_GRAPHEMES = 20

/** Reserved for the future @ syntax. Half-width first, then the full-width forms. */
export const FORBIDDEN = [
  '@', '.', ':', '#', '[', ']', '(', ')', '/', '\\', ',', ';', '|', '<', '>', '"', "'", '{', '}',
  '＠', '．', '：', '＃', '［', '］', '（', '）', '／', '＼', '，', '；', '｜', '＜', '＞', '＂', '＇', '｛', '｝',
]

// Same explicit ranges as Rust is_invisible. ZWJ, ZWNJ and variation selectors are allowed.
const INVISIBLE_RANGES: [number, number][] = [
  [0xad, 0xad], [0x61c, 0x61c], [0x180e, 0x180e], [0x200b, 0x200b], [0x200e, 0x200f],
  [0x2028, 0x2029], [0x202a, 0x202e], [0x2060, 0x2064], [0x2066, 0x2069],
  [0xfeff, 0xfeff], [0xfff9, 0xfffb],
]

type SegmenterCtor = new (
  locale?: string,
  options?: { granularity: 'grapheme' },
) => { segment(input: string): Iterable<{ segment: string }> }

const Segmenter = (Intl as { Segmenter?: SegmenterCtor }).Segmenter

export function isInvisible(ch: string): boolean {
  const cp = ch.codePointAt(0) ?? -1
  return INVISIBLE_RANGES.some(([lo, hi]) => cp >= lo && cp <= hi)
}

function isForbidden(ch: string): boolean {
  return /\s/u.test(ch) || /\p{Cc}/u.test(ch) || FORBIDDEN.includes(ch)
}

function graphemes(s: string): string[] {
  if (!Segmenter) return [...s]
  return Array.from(new Segmenter(undefined, { granularity: 'grapheme' }).segment(s), (x) => x.segment)
}

export function graphemeCount(s: string): number {
  return graphemes(s).length
}

export function normalizeNfc(s: string): string {
  return s.normalize('NFC')
}

/** NFC, drops invisible characters, turns forbidden characters and whitespace runs into one `-`. */
export function sanitize(input: string, max: number): string {
  let out = ''
  for (const ch of normalizeNfc(input)) {
    if (isInvisible(ch)) continue
    const c = isForbidden(ch) ? '-' : ch
    if (c === '-' && out.endsWith('-')) continue
    out += c
  }
  return graphemes(out.replace(/^-+|-+$/g, '')).slice(0, max).join('')
}

function validate(s: string, max: number, zh: string, en: string): string | null {
  if (s.trim() === '') return labelNow(`${zh}不可為空`, `${en} is empty`)
  const chars = [...s]
  if (chars.some((ch) => '{}｛｝'.includes(ch))) return labelNow(`${zh}不可含有 { } ｛ ｝`, `${en} may not contain { } ｛ ｝`)
  if (chars.some(isForbidden)) return labelNow(`${zh}含有不允許的字元`, `${en} has a forbidden character`)
  if (chars.some(isInvisible)) return labelNow(`${zh}含有看不見的字元`, `${en} has an invisible character`)
  if (graphemeCount(s) > max) return labelNow(`${zh}過長`, `${en} is too long`)
  if (normalizeNfc(s) !== s) return labelNow(`${zh}必須是 NFC 格式`, `${en} must be NFC-normalized`)
  return null
}

export function validateHandle(s: string): string | null {
  return validate(s, MAX_HANDLE_GRAPHEMES, '代號', 'Handle')
}

export function validateKey(s: string): string | null {
  return validate(s, MAX_KEY_GRAPHEMES, '鍵', 'Key')
}
