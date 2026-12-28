import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findMentions, formatMention, highlightSegments, mentionTriggerAt, parseMention, spliceMention } from './mention'

interface Vectors {
  parse: Array<{ text: string; ok?: { handle: string; alias: null | { head: string; other: string; part: 'address' | 'kind' | number }; slot?: string }; error?: string }>
  literals: Array<{ text: string; found: string[] }>
}

// Same file as the Rust tests in src-tauri/src/db/mention.rs and src-tauri/src/db/mention_ids.rs.
const vectors: Vectors = JSON.parse(readFileSync(join(process.cwd(), 'shared/mention-literal-vectors.json'), 'utf8'))

describe('shared vectors', () => {
  it.each(vectors.parse.map((c) => [c.text, c] as const))('parses %j', (_, c) => {
    const r = parseMention(c.text)
    if (c.error) {
      expect(r).toEqual({ ok: false, error: c.error })
      return
    }
    expect(r).toEqual({ ok: true, mention: { handle: c.ok?.handle, ...(c.ok?.alias && { alias: c.ok.alias }), ...(c.ok?.slot && { slot: c.ok.slot }) } })
  })

  it.each(vectors.literals.map((c) => [c.text, c] as const))('finds the literals in %j', (_, c) => {
    expect(findMentions(c.text).map((m) => m.raw)).toEqual(c.found)
  })
})

describe('parseMention', () => {
  it('reads a braced alias with the holder last and the source first', () => {
    expect(parseMention('{{ann:師徒:bob:2}}')).toEqual({
      ok: true,
      mention: { handle: 'bob', alias: { head: '師徒', other: 'ann', part: 2 } },
    })
  })

  it('reads the legacy @ alias with the holder first', () => {
    expect(parseMention('@bob:師徒:ann:2')).toEqual({
      ok: true,
      mention: { handle: 'bob', alias: { head: '師徒', other: 'ann', part: 2 } },
    })
  })

  it('reads an unclosed brace literal as unclosed', () => {
    expect(parseMention('{{hero')).toEqual({ ok: false, error: 'unclosed' })
  })
})

describe('formatMention', () => {
  it('writes an entry mention in braces', () => {
    expect(formatMention({ handle: 'hero' })).toBe('{{hero}}')
  })

  it('writes the source first and the holder last. Without an idx it is the name of the holder', () => {
    expect(formatMention({ handle: 'bob', head: '師徒', other: 'ann' })).toBe('{{ann:師徒:bob}}')
    expect(formatMention({ handle: 'bob', head: '師徒', other: 'ann', idx: 1 })).toBe('{{ann:師徒:bob:1}}')
    expect(formatMention({ handle: 'bob', head: '師徒', other: 'ann', idx: 2 })).toBe('{{ann:師徒:bob:2}}')
  })

  it('rejects head without other, idx without head, and idx below 1', () => {
    expect(() => formatMention({ handle: 'a', head: 'b' })).toThrow(RangeError)
    expect(() => formatMention({ handle: 'a', idx: 2 })).toThrow(RangeError)
    expect(() => formatMention({ handle: 'a', head: 'b', other: 'c', idx: 0 })).toThrow(RangeError)
  })

  it('round-trips canonical text through parseMention', () => {
    for (const s of ['{{hero}}', '{{ann:弟子:hero:2}}', '{{a:b:c}}', '{{a:b:c:#}}']) {
      const r = parseMention(s)
      if (!r.ok) throw new Error(s)
      const alias = r.mention.alias
      expect(
        formatMention(
          alias
            ? { handle: r.mention.handle, head: alias.head, other: alias.other, idx: alias.part === 'address' ? undefined : alias.part === 'kind' ? '#' : alias.part }
            : { handle: r.mention.handle },
        ),
      ).toBe(s)
    }
  })
})

describe('mention text helpers', () => {
  it('finds legacy @ tokens and leaves trailing colons out', () => {
    const text = '見 @hero、@ann:title:mira:2 與 mail@x 和 @hero:'
    expect(findMentions(text).map((m) => m.raw)).toEqual(['@hero', '@ann:title:mira:2', '@hero'])
    expect(findMentions(text)[1]).toEqual({ start: 8, end: 8 + '@ann:title:mira:2'.length, raw: '@ann:title:mira:2' })
  })

  it('opens the at trigger right after a typed @', () => {
    expect(mentionTriggerAt('見 @', 3)).toEqual({ start: 2, end: 3, stage: 'at', char: '@' })
    expect(mentionTriggerAt('mail@', 5)).toBeNull()
    expect(mentionTriggerAt('他看著@', 4)).toEqual({ start: 3, end: 4, stage: 'at', char: '@' })
    expect(mentionTriggerAt('他看著＠', 4)).toEqual({ start: 3, end: 4, stage: 'at', char: '＠' })
    expect(mentionTriggerAt('mail＠', 5)).toBeNull()
    expect(mentionTriggerAt('見 @he', 5)).toBeNull()
  })

  it('reads the entry trigger for a name being typed after {{', () => {
    expect(mentionTriggerAt('見 {{he', 6)).toEqual({ start: 2, end: 6, stage: 'entry', query: 'he' })
    expect(mentionTriggerAt('見 {{', 4)).toEqual({ start: 2, end: 4, stage: 'entry', query: '' })
    expect(mentionTriggerAt('見 hero', 6)).toBeNull()
  })

  it('extends the trigger over a closing pair right after the caret', () => {
    expect(mentionTriggerAt('見 {{he}} 後', 6)).toEqual({ start: 2, end: 8, stage: 'entry', query: 'he' })
    expect(mentionTriggerAt('｛｛he｝｝', 4)).toEqual({ start: 0, end: 6, stage: 'entry', query: 'he' })
  })

  it('reads the key trigger after the source, up to the relation kind and holder', () => {
    expect(mentionTriggerAt('{{hero:', 7)).toEqual({ start: 0, end: 7, stage: 'key', handle: 'hero', query: '' })
    expect(mentionTriggerAt('{{hero:ti', 9)).toEqual({ start: 0, end: 9, stage: 'key', handle: 'hero', query: 'ti' })
    expect(mentionTriggerAt('{{hero:title:mi', 15)).toEqual({ start: 0, end: 15, stage: 'key', handle: 'hero', query: 'title:mi' })
  })

  it('reads the slot trigger after the entry and a dot', () => {
    expect(mentionTriggerAt('{{ann.', 6)).toEqual({ start: 0, end: 6, stage: 'slot', handle: 'ann', query: '' })
    expect(mentionTriggerAt('{{ann．年', 7)).toEqual({ start: 0, end: 7, stage: 'slot', handle: 'ann', query: '年' })
    expect(mentionTriggerAt('{{ann.年}}', 7)).toEqual({ start: 0, end: 9, stage: 'slot', handle: 'ann', query: '年' })
    expect(mentionTriggerAt('{{ann:師.', 8)).toEqual({ start: 0, end: 8, stage: 'key', handle: 'ann', query: '師.' })
    expect(mentionTriggerAt('{{.', 3)).toBeNull()
  })

  it('reads the value trigger once the holder is followed by a colon', () => {
    expect(mentionTriggerAt('{{hero:title:mira:', 18)).toEqual({
      start: 0,
      end: 18,
      stage: 'value',
      handle: 'mira',
      key: 'title:hero',
      idx: '',
    })
    expect(mentionTriggerAt('{{hero:title:mira:12', 20)).toMatchObject({ stage: 'value', handle: 'mira', idx: '12' })
    expect(mentionTriggerAt('{{hero:title:mira:#', 19)).toMatchObject({ stage: 'value', idx: '#' })
    expect(mentionTriggerAt('｛｛hero：title：mira：＃', 19)).toMatchObject({ stage: 'value', idx: '＃' })
    expect(mentionTriggerAt('{{hero:title:mira:１', 19)).toMatchObject({ stage: 'value', idx: '１' })
  })

  it('closes the trigger for an empty source, an empty key part, or a non-digit index', () => {
    expect(mentionTriggerAt('{{:title', 8)).toBeNull()
    expect(mentionTriggerAt('{{hero::mira:', 13)).toBeNull()
    expect(mentionTriggerAt('{{hero:title:mira:x', 19)).toBeNull()
    expect(mentionTriggerAt('{{a:b:c:1:2', 11)).toBeNull()
  })

  it('replaces the trigger with the inserted text and moves the caret after it', () => {
    const trigger = mentionTriggerAt('見 {{he 後', 6)!
    expect(spliceMention('見 {{he 後', trigger, 6, '{{hero}}')).toEqual({ text: '見 {{hero}} 後', caret: 10 })
  })

  it('splits text into plain runs and styled tokens', () => {
    const states = { '{{hero}}': 'resolved', '@nobody': 'broken' } as const
    expect(highlightSegments('見 {{hero}} 與 @nobody', (raw) => states[raw as '{{hero}}'] ?? 'pending')).toEqual([
      { text: '見 ' },
      { text: '{{hero}}', token: { raw: '{{hero}}', state: 'resolved' } },
      { text: ' 與 ' },
      { text: '@nobody', token: { raw: '@nobody', state: 'broken' } },
    ])
  })
})
