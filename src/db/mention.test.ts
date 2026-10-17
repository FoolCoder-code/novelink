import { describe, expect, it } from 'vitest'
import { findMentions, formatMention, highlightSegments, mentionTriggerAt, parseMention, spliceMention } from './mention'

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

describe('mention text helpers', () => {
  it('finds each mention token and leaves trailing colons out', () => {
    const text = '見 @hero、@ann:title:mira:2 與 mail@x 和 @hero:'
    expect(findMentions(text).map((m) => m.raw)).toEqual(['@hero', '@ann:title:mira:2', '@hero'])
    expect(findMentions(text)[1]).toEqual({ start: 8, end: 8 + '@ann:title:mira:2'.length, raw: '@ann:title:mira:2' })
  })

  it('reads the trigger for a handle being typed', () => {
    expect(mentionTriggerAt('見 @he', 5)).toEqual({ start: 2, handle: null, query: 'he' })
    expect(mentionTriggerAt('見 @', 3)).toEqual({ start: 2, handle: null, query: '' })
    expect(mentionTriggerAt('見 @he 後', 5)).toEqual({ start: 2, handle: null, query: 'he' })
    expect(mentionTriggerAt('見 hero', 6)).toBeNull()
  })

  it('reads the alias trigger after the first colon', () => {
    expect(mentionTriggerAt('@hero:', 6)).toEqual({ start: 0, handle: 'hero', query: '' })
    expect(mentionTriggerAt('@hero:ti', 8)).toEqual({ start: 0, handle: 'hero', query: 'ti' })
  })

  it('closes the alias list once an index is being typed', () => {
    expect(mentionTriggerAt('@hero:title:mira:', 17)).toBeNull()
    expect(mentionTriggerAt('@:title', 7)).toBeNull()
  })

  it('replaces the trigger with the inserted text and moves the caret after it', () => {
    const trigger = mentionTriggerAt('見 @he 後', 5)!
    expect(spliceMention('見 @he 後', trigger, 5, '@hero')).toEqual({ text: '見 @hero 後', caret: 7 })
  })

  it('splits text into plain runs and styled tokens', () => {
    const states = { '@hero': 'resolved', '@nobody': 'broken' } as const
    expect(highlightSegments('見 @hero 與 @nobody', (raw) => states[raw as '@hero'] ?? 'pending')).toEqual([
      { text: '見 ' },
      { text: '@hero', token: { raw: '@hero', state: 'resolved' } },
      { text: ' 與 ' },
      { text: '@nobody', token: { raw: '@nobody', state: 'broken' } },
    ])
  })
})
