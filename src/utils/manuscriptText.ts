/** Current scene body format. The legacy `{"text": "..."}` placeholder format still reads. */
const BODY_VERSION = 1

export function encodeBody(text: string): string {
  return JSON.stringify({ v: BODY_VERSION, text })
}

/**
 * Stored text of a scene body. A null body is empty. Null means the body is in no known format,
 * and the caller must not write over it.
 */
export function decodeBody(bodyJson: string | null): string | null {
  if (bodyJson === null) return ''
  let parsed: unknown
  try {
    parsed = JSON.parse(bodyJson)
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null || !('text' in parsed) || typeof parsed.text !== 'string') {
    return null
  }
  if ('v' in parsed && parsed.v !== BODY_VERSION) return null
  return parsed.text
}

/** Each CJK character and each Latin or digit run counts as one word. Punctuation does not count. */
const CJK_CHAR = /[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]/g
const LATIN_WORD = /[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g

export function countWords(text: string): number {
  return (text.match(CJK_CHAR)?.length ?? 0) + (text.match(LATIN_WORD)?.length ?? 0)
}

/** A path of titles. A scene that only holds its chapter's text has the chapter's name, which is not said twice. */
export function pathText(titles: readonly string[]): string {
  return titles.filter((title, i) => title !== titles[i - 1]).join(' / ')
}

export function formatCount(value: number): string {
  return value.toLocaleString('en-US')
}
