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
})

describe('mirrorTail', () => {
  it('adds a glyph after a trailing newline', () => {
    expect(mirrorTail('a\n')).toBe(' ')
  })

  it('adds nothing otherwise', () => {
    expect(mirrorTail('a')).toBe('')
  })
})
