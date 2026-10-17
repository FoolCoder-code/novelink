import { describe, expect, it } from 'vitest'
import { formatMention, parseMention } from './mention'

// Same table as the Rust tests in src-tauri/src/db/mention.rs.
const CASES: Array<{ input: string; mention?: object; error?: string }> = [
  { input: '@hero', mention: { handle: 'hero' } },
  { input: '@hero:弟子:ann:2', mention: { handle: 'hero', alias: { head: '弟子', other: 'ann', idx: 2 } } },
  { input: '@hero:弟子:ann:1', mention: { handle: 'hero', alias: { head: '弟子', other: 'ann', idx: 1 } } },
  { input: '@hero:弟子:ann', mention: { handle: 'hero', alias: { head: '弟子', other: 'ann', idx: 1 } } },
  { input: '@a:b:c:0', error: 'badIndex' },
  { input: '@a:b:c:00', error: 'badIndex' },
  { input: '@a:b:c:x', error: 'badIndex' },
  { input: '@a:b:c:-1', error: 'badIndex' },
  { input: '@a:b:c:1a', error: 'badIndex' },
  { input: '@a:b:c:１', error: 'badIndex' },
  { input: '@a:b:c:99', mention: { handle: 'a', alias: { head: 'b', other: 'c', idx: 99 } } },
  { input: '@hero：弟子：ann：2', mention: { handle: 'hero', alias: { head: '弟子', other: 'ann', idx: 2 } } },
  { input: '@hero:弟子：ann', mention: { handle: 'hero', alias: { head: '弟子', other: 'ann', idx: 1 } } },
  { input: '@HERO', mention: { handle: 'HERO' } },
  { input: '@a:b:c:1:2', error: 'tooManySegments' },
  { input: '@a:b:c:d:e:f', error: 'tooManySegments' },
  { input: '@', error: 'emptySegment' },
  { input: '@:b:c', error: 'emptySegment' },
  { input: '@a::c', error: 'emptySegment' },
  { input: '@a:b:', error: 'emptySegment' },
  { input: '@a:b:c:', error: 'emptySegment' },
  { input: '@a:b::1', error: 'emptySegment' },
  { input: '@a:b', error: 'incompleteAlias' },
  { input: 'hero', error: 'noAt' },
  { input: 'hero:弟子:ann', error: 'noAt' },
  { input: '', error: 'noAt' },
]

describe('parseMention', () => {
  for (const c of CASES) {
    it(`parses ${JSON.stringify(c.input)}`, () => {
      const r = parseMention(c.input)
      if (c.error) {
        expect(r).toEqual({ ok: false, error: c.error })
      } else {
        expect(r).toEqual({ ok: true, mention: c.mention })
      }
    })
  }

  it('round-trips canonical text through formatMention', () => {
    for (const s of ['@hero', '@hero:弟子:ann:2', '@a:b:c']) {
      const r = parseMention(s)
      if (!r.ok) throw new Error(s)
      const alias = r.mention.alias
      expect(
        formatMention(
          alias
            ? { handle: r.mention.handle, head: alias.head, other: alias.other, idx: alias.idx }
            : { handle: r.mention.handle },
        ),
      ).toBe(s)
    }
  })
})

describe('formatMention', () => {
  it('writes a name mention', () => {
    expect(formatMention({ handle: 'hero' })).toBe('@hero')
  })

  it('omits idx 1 and writes other indexes', () => {
    expect(formatMention({ handle: 'hero', head: '弟子', other: 'ann' })).toBe('@hero:弟子:ann')
    expect(formatMention({ handle: 'hero', head: '弟子', other: 'ann', idx: 1 })).toBe('@hero:弟子:ann')
    expect(formatMention({ handle: 'hero', head: '弟子', other: 'ann', idx: 2 })).toBe('@hero:弟子:ann:2')
  })

  it('rejects head without other, idx without head, and idx below 1', () => {
    expect(() => formatMention({ handle: 'a', head: 'b' })).toThrow(RangeError)
    expect(() => formatMention({ handle: 'a', idx: 2 })).toThrow(RangeError)
    expect(() => formatMention({ handle: 'a', head: 'b', other: 'c', idx: 0 })).toThrow(RangeError)
  })
})
