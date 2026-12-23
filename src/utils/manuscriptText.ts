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

/** A path of titles. A scene that only holds its chapter's text has the chapter's name, which is not said twice. */
export function pathText(titles: readonly string[]): string {
  return titles.filter((title, i) => title !== titles[i - 1]).join(' / ')
}

export function formatCount(value: number): string {
  return value.toLocaleString('en-US')
}
