import { describe, expect, it } from 'vitest'
import type { Anchor } from './anchors'
import { dimSpans, mirrorTail, spansOf } from './spans'

const anchor = (start: number, length: number, missing = false): Anchor => ({
  start,
  length,
  missing,
  ref: { entryId: 'e1' },
})

describe('dimSpans', () => {
  it('dims every paragraph but the caret paragraph', () => {
    const spans = dimSpans('one\ntwo\nthree', 5)
    expect(spans.map((s) => [s.text, s.dim])).toEqual([
      ['one\n', true],
      ['two', false],
      ['\nthree', true],
    ])
  })

  it('leaves out empty parts', () => {
    expect(dimSpans('solo', 2).map((s) => s.text)).toEqual(['solo'])
  })
})

describe('spansOf', () => {
  it('splits the display around the anchors', () => {
    const spans = spansOf('hi @林默 now', [anchor(3, 3)])
    expect(spans).toEqual([
      { text: 'hi ', start: 0, end: 3, anchor: false, missing: false },
      { text: '@林默', start: 3, end: 6, anchor: true, missing: false },
      { text: ' now', start: 6, end: 10, anchor: false, missing: false },
    ])
  })

  it('marks a missing anchor', () => {
    expect(spansOf('x', [anchor(0, 1, true)])[0]).toMatchObject({ anchor: true, missing: true })
  })

  it('returns no spans for empty text', () => {
    expect(spansOf('', [])).toEqual([])
  })

  it('splits a broken literal out as a missing span and leaves a resolved one plain', () => {
    const spans = spansOf('a {{nobody}} b {{hero}}', [], new Set(['{{nobody}}']))
    expect(spans.map((s) => [s.text, s.missing])).toEqual([
      ['a ', false],
      ['{{nobody}}', true],
      [' b {{hero}}', false],
    ])
  })

  it('marks a broken literal beside an anchor and keeps the anchor', () => {
    const spans = spansOf('見 林默 {{x}}', [anchor(2, 2)], new Set(['{{x}}']))
    expect(spans.map((s) => [s.text, s.anchor, s.missing])).toEqual([
      ['見 ', false, false],
      ['林默', true, false],
      [' ', false, false],
      ['{{x}}', false, true],
    ])
  })
})

describe('mirrorTail', () => {
  it('adds a glyph after a trailing newline', () => {
    expect(mirrorTail('a\n')).toBe(' ')
  })

  it('adds nothing otherwise', () => {
    expect(mirrorTail('a')).toBe('')
  })
})
