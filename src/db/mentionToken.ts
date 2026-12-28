// Mirrors src-tauri/src/db/mention_token.rs. A stored token is U+E000 + body + U+E001, with UUIDs that need no escaping.
// Body: `e:<entryId>`, `a:<holderId>:<aliasValueId>`, `n:<holderId>:<relationId>`, `k:<holderId>:<relationId>` or
// `s:<entryId>:<slotId>`.
// Shared vectors: shared/mention-token-vectors.json.

export const OPEN = ''
export const CLOSE = ''

export type TokenRef =
  | { kind: 'entry'; entryId: string }
  | { kind: 'alias'; holderId: string; aliasValueId: string }
  /** The holder's own name, reached through a relation that it holds. */
  | { kind: 'relationTarget'; holderId: string; relationId: string }
  /** The name of the relation itself. It names no entry. */
  | { kind: 'relationKind'; holderId: string; relationId: string }
  /** The value of one of the entry's fields. It names no entry. */
  | { kind: 'slot'; entryId: string; slotId: string }

export type Segment = { text: string } | { token: TokenRef }

const ID = /^[0-9A-Za-z-]+$/

export function tokenBody(token: TokenRef): string {
  if (token.kind === 'entry') return `e:${token.entryId}`
  if (token.kind === 'alias') return `a:${token.holderId}:${token.aliasValueId}`
  if (token.kind === 'slot') return `s:${token.entryId}:${token.slotId}`
  return `${token.kind === 'relationTarget' ? 'n' : 'k'}:${token.holderId}:${token.relationId}`
}

export function formatToken(token: TokenRef): string {
  return `${OPEN}${tokenBody(token)}${CLOSE}`
}

/** Strict: the body must be exactly one of the canonical forms. */
export function parseBody(body: string): TokenRef | null {
  const parts = body.split(':')
  if (parts.length === 2 && parts[0] === 'e' && ID.test(parts[1])) {
    return { kind: 'entry', entryId: parts[1] }
  }
  if (parts.length === 3 && parts[0] === 'a' && ID.test(parts[1]) && ID.test(parts[2])) {
    return { kind: 'alias', holderId: parts[1], aliasValueId: parts[2] }
  }
  if (parts.length === 3 && (parts[0] === 'n' || parts[0] === 'k') && ID.test(parts[1]) && ID.test(parts[2])) {
    return { kind: parts[0] === 'n' ? 'relationTarget' : 'relationKind', holderId: parts[1], relationId: parts[2] }
  }
  if (parts.length === 3 && parts[0] === 's' && ID.test(parts[1]) && ID.test(parts[2])) {
    return { kind: 'slot', entryId: parts[1], slotId: parts[2] }
  }
  return null
}

/** Splits text into runs and valid tokens. A marker that does not start a valid token stays in its run. */
export function splitSegments(text: string): Segment[] {
  const out: Segment[] = []
  let runStart = 0
  let from = 0
  for (;;) {
    const open = text.indexOf(OPEN, from)
    if (open < 0) break
    const hit = tokenAt(text, open)
    if (hit) {
      pushText(out, text.slice(runStart, open))
      out.push({ token: hit.token })
      runStart = hit.end
      from = hit.end
    } else {
      from = open + 1
    }
  }
  pushText(out, text.slice(runStart))
  return out
}

function tokenAt(text: string, open: number): { token: TokenRef; end: number } | null {
  const bodyStart = open + 1
  const close = text.indexOf(CLOSE, bodyStart)
  if (close < 0) return null
  const body = text.slice(bodyStart, close)
  if (body.includes(OPEN)) return null
  const token = parseBody(body)
  return token ? { token, end: close + 1 } : null
}

function pushText(out: Segment[], text: string): void {
  if (text === '') return
  const last = out[out.length - 1]
  if (last && 'text' in last) last.text += text
  else out.push({ text })
}

/** Stored form of user text: stray markers are removed, valid tokens are kept. */
export function stripStray(text: string): string {
  return splitSegments(text)
    .map((seg) => ('token' in seg ? formatToken(seg.token) : seg.text.split(OPEN).join('').split(CLOSE).join('')))
    .join('')
}
