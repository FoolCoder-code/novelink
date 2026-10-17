import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CLOSE, OPEN, formatToken, parseBody, splitSegments, stripStray, type Segment, type TokenRef } from './mentionToken'

interface Vectors {
  parseBody: Array<{ body: string; ok: null | { kind: 'entry'; entryId: string } | { kind: 'alias'; holderId: string; relationId: string; idx: number } }>
  segments: Array<{ text: string; segments: Array<string | { body: string }> }>
  strip: Array<{ input: string; output: string }>
}

// Same file as the Rust tests in src-tauri/src/db/mention_token.rs.
const vectors: Vectors = JSON.parse(readFileSync(join(process.cwd(), 'shared/mention-token-vectors.json'), 'utf8'))

function expectedToken(ok: NonNullable<Vectors['parseBody'][number]['ok']>): TokenRef {
  return ok.kind === 'entry'
    ? { kind: 'entry', entryId: ok.entryId }
    : { kind: 'alias', holderId: ok.holderId, relationId: ok.relationId, idx: ok.idx }
}

describe('shared vectors', () => {
  it.each(vectors.parseBody.map((c) => [c.body, c] as const))('parses body %j', (_, c) => {
    if (c.ok === null) {
      expect(parseBody(c.body)).toBeNull()
      return
    }
    const token = parseBody(c.body)
    expect(token).toEqual(expectedToken(c.ok))
    expect(formatToken(token as TokenRef)).toBe(`${OPEN}${c.body}${CLOSE}`)
  })

  it.each(vectors.segments.map((c) => [c.text, c] as const))('splits %j', (_, c) => {
    const expected: Segment[] = c.segments.map((item) =>
      typeof item === 'string' ? { text: item } : { token: parseBody(item.body) as TokenRef },
    )
    expect(splitSegments(c.text)).toEqual(expected)
  })

  it.each(vectors.strip.map((c) => [c.input, c] as const))('strips %j', (_, c) => {
    expect(stripStray(c.input)).toBe(c.output)
    expect(stripStray(c.output)).toBe(c.output)
  })
})

describe('mention tokens', () => {
  it('formats entry and alias tokens with the canonical body', () => {
    expect(formatToken({ kind: 'entry', entryId: 'e1' })).toBe(`${OPEN}e:e1${CLOSE}`)
    expect(formatToken({ kind: 'alias', holderId: 'h', relationId: 'r', idx: 3 })).toBe(`${OPEN}a:h:r:3${CLOSE}`)
  })

  it('keeps unicode text around adjacent tokens', () => {
    const t = `${OPEN}e:a${CLOSE}`
    expect(splitSegments(`師${t}徒${t}`)).toHaveLength(4)
  })
})
