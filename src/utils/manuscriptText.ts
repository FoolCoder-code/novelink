/** Placeholder body format `{"text": "..."}` until the real editor defines its document shape. */
export function encodeBody(text: string): string {
  return JSON.stringify({ text })
}

/** Reads the placeholder body. Anything that does not match the format reads as empty. */
export function decodeBody(bodyJson: string | null): string {
  if (bodyJson === null) return ''
  try {
    const parsed: unknown = JSON.parse(bodyJson)
    if (typeof parsed === 'object' && parsed !== null && 'text' in parsed && typeof parsed.text === 'string') {
      return parsed.text
    }
  } catch {
    /* not JSON: treated as empty below */
  }
  return ''
}

const CJK_CHAR = /[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]/g
const LATIN_WORD = /[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g

/** Each CJK character and each Latin or digit run counts as one word. Punctuation does not count. */
export function countWords(text: string): number {
  return (text.match(CJK_CHAR)?.length ?? 0) + (text.match(LATIN_WORD)?.length ?? 0)
}

export function formatCount(value: number): string {
  return value.toLocaleString('en-US')
}
