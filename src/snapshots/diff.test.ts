import { describe, expect, it } from 'vitest'
import { type CharPart, collapseUnchanged, diffChars, diffParagraphs, hunks, lineMark, type ParagraphRow } from './diff'

const O = ''
const C = ''

const kinds = (rows: ParagraphRow[]) => rows.map((r) => r.kind)

const sideText = (parts: CharPart[], side: 'old' | 'new') =>
  parts
    .filter((p) => p.kind === 'same' || (side === 'old' ? p.kind === 'removed' : p.kind === 'added'))
    .map((p) => p.text)
    .join('')

function seededText(length: number, seed: number, alphabet: string): string {
  let s = seed
  let out = ''
  for (let i = 0; i < length; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff
    out += alphabet[s % alphabet.length]
  }
  return out
}

describe('diffParagraphs', () => {
  it('returns same rows for identical texts', () => {
    const rows = diffParagraphs('one\ntwo', 'one\ntwo')
    expect(kinds(rows)).toEqual(['same', 'same'])
    expect(rows[1]).toEqual({ kind: 'same', oldIndex: 1, newIndex: 1, old: 'two', new: 'two' })
  })

  it('marks a pure addition with a null old side', () => {
    const rows = diffParagraphs('one\nthree', 'one\ntwo\nthree')
    expect(kinds(rows)).toEqual(['same', 'added', 'same'])
    expect(rows[1]).toEqual({ kind: 'added', oldIndex: null, newIndex: 1, old: null, new: 'two' })
  })

  it('marks a pure removal with a null new side', () => {
    const rows = diffParagraphs('one\ntwo\nthree', 'one\nthree')
    expect(kinds(rows)).toEqual(['same', 'removed', 'same'])
    expect(rows[1]).toEqual({ kind: 'removed', oldIndex: 1, newIndex: null, old: 'two', new: null })
  })

  it('treats a moved paragraph as a removal plus an addition', () => {
    const rows = diffParagraphs('A\nB\nC', 'B\nC\nA')
    expect(kinds(rows)).toEqual(['removed', 'same', 'same', 'added'])
  })

  it('pairs a similar paragraph as modified with char parts', () => {
    const rows = diffParagraphs('Hello world\nEnd.', 'Hello World\nEnd.')
    expect(kinds(rows)).toEqual(['modified', 'same'])
    expect(rows[0].parts).toEqual([
      { kind: 'same', text: 'Hello ' },
      { kind: 'removed', text: 'w' },
      { kind: 'added', text: 'W' },
      { kind: 'same', text: 'orld' },
    ])
  })

  it('keeps dissimilar neighbours as removed and added', () => {
    const rows = diffParagraphs('abc', 'xyz')
    expect(kinds(rows)).toEqual(['removed', 'added'])
    expect(rows[0].newIndex).toBeNull()
    expect(rows[1].oldIndex).toBeNull()
  })

  it('handles empty strings', () => {
    expect(diffParagraphs('', '')).toEqual([])
    expect(diffParagraphs('', 'a')).toEqual([{ kind: 'added', oldIndex: null, newIndex: 0, old: null, new: 'a' }])
    expect(diffParagraphs('a', '')).toEqual([{ kind: 'removed', oldIndex: 0, newIndex: null, old: 'a', new: null }])
  })

  it('ignores a single trailing newline', () => {
    expect(kinds(diffParagraphs('a\nb\n', 'a\nb'))).toEqual(['same', 'same'])
  })

  it('keeps a mention token one unit in paragraph pairing', () => {
    const rows = diffParagraphs(`Meet ${O}e:1${C} at dawn`, `Meet ${O}e:2${C} at dawn`)
    expect(rows[0].kind).toBe('modified')
    expect(rows[0].parts).toEqual([
      { kind: 'same', text: 'Meet ' },
      { kind: 'removed', text: `${O}e:1${C}` },
      { kind: 'added', text: `${O}e:2${C}` },
      { kind: 'same', text: ' at dawn' },
    ])
  })

  it('diffs 5000 paragraphs with a few edits within a second', () => {
    const older = Array.from({ length: 5000 }, (_, i) => `paragraph ${i}`)
    const newer = older.map((p, i) => (i % 500 === 0 ? `changed ${i}` : p))
    newer.splice(2500, 0, 'inserted')
    const start = performance.now()
    const rows = diffParagraphs(older.join('\n'), newer.join('\n'))
    expect(performance.now() - start).toBeLessThan(1000)
    expect(rows.filter((r) => r.kind === 'same')).toHaveLength(4990)
    expect(rows.some((r) => r.kind === 'added' && r.new === 'inserted')).toBe(true)
  })

  it('degrades a fully reordered 5000-paragraph text within a second', () => {
    const older = Array.from({ length: 5000 }, (_, i) => `line ${i}`)
    const newer = [...older].reverse()
    const start = performance.now()
    const rows = diffParagraphs(older.join('\n'), newer.join('\n'))
    expect(performance.now() - start).toBeLessThan(1000)
    expect(rows.filter((r) => r.oldIndex !== null)).toHaveLength(5000)
    expect(rows.filter((r) => r.newIndex !== null)).toHaveLength(5000)
  })
})

describe('diffChars', () => {
  it('returns one same part for identical text', () => {
    expect(diffChars('abc', 'abc')).toEqual([{ kind: 'same', text: 'abc' }])
  })

  it('returns removed then added parts for a change', () => {
    expect(diffChars('abc', 'abd')).toEqual([
      { kind: 'same', text: 'ab' },
      { kind: 'removed', text: 'c' },
      { kind: 'added', text: 'd' },
    ])
  })

  it('handles CJK per character', () => {
    expect(diffChars('你好世界', '你好地界')).toEqual([
      { kind: 'same', text: '你好' },
      { kind: 'removed', text: '世' },
      { kind: 'added', text: '地' },
      { kind: 'same', text: '界' },
    ])
  })

  it('keeps mention tokens atomic', () => {
    expect(diffChars(`x${O}e:1${C}y`, `x${O}e:2${C}y`)).toEqual([
      { kind: 'same', text: 'x' },
      { kind: 'removed', text: `${O}e:1${C}` },
      { kind: 'added', text: `${O}e:2${C}` },
      { kind: 'same', text: 'y' },
    ])
  })

  it('keeps an equal mention as same', () => {
    expect(diffChars(`${O}a:h:2${C}1`, `${O}a:h:2${C}2`)).toEqual([
      { kind: 'same', text: `${O}a:h:2${C}` },
      { kind: 'removed', text: '1' },
      { kind: 'added', text: '2' },
    ])
  })

  it('handles empty strings', () => {
    expect(diffChars('', '')).toEqual([])
    expect(diffChars('', 'ab')).toEqual([{ kind: 'added', text: 'ab' }])
    expect(diffChars('ab', '')).toEqual([{ kind: 'removed', text: 'ab' }])
  })

  it('keeps both sides intact on a 20000-character paragraph within a second', () => {
    const base = seededText(20000, 7, 'abcdefgh，你好 ')
    const edited = base.split('').map((ch, i) => (i % 500 === 0 ? 'Z' : ch)).join('')
    const start = performance.now()
    const parts = diffChars(base, edited)
    expect(performance.now() - start).toBeLessThan(1000)
    expect(sideText(parts, 'old')).toBe(base)
    expect(sideText(parts, 'new')).toBe(edited)
  })

  it('degrades a fully different 20000-character paragraph within a second', () => {
    const older = seededText(20000, 1, 'abcdefgh')
    const newer = seededText(20000, 2, 'stuvwxyz')
    const start = performance.now()
    const parts = diffChars(older, newer)
    expect(performance.now() - start).toBeLessThan(1000)
    expect(sideText(parts, 'old')).toBe(older)
    expect(sideText(parts, 'new')).toBe(newer)
  })
})

describe('collapseUnchanged', () => {
  const changed = (text: string): ParagraphRow => ({ kind: 'added', oldIndex: null, newIndex: 0, old: null, new: text })
  const same = (i: number): ParagraphRow => ({ kind: 'same', oldIndex: i, newIndex: i, old: `${i}`, new: `${i}` })

  it('folds the middle of a long unchanged run and keeps context next to the change', () => {
    const rows = [...Array.from({ length: 10 }, (_, i) => same(i)), changed('x'), ...Array.from({ length: 10 }, (_, i) => same(i + 11))]
    const items = collapseUnchanged(rows, 2)
    expect(items.map((it) => it.type)).toEqual(['fold', 'row', 'row', 'row', 'row', 'row', 'fold'])
    const folds = items.filter((it) => it.type === 'fold')
    expect(folds[0]).toEqual({ type: 'fold', count: 8, rows: rows.slice(0, 8) })
    expect(folds[1]).toEqual({ type: 'fold', count: 8, rows: rows.slice(13, 21) })
  })

  it('keeps short unchanged runs unfolded', () => {
    const rows = [same(0), same(1), changed('x'), same(3)]
    expect(collapseUnchanged(rows, 2).map((it) => it.type)).toEqual(['row', 'row', 'row', 'row'])
  })

  it('folds a run of identical rows completely', () => {
    const rows = Array.from({ length: 7 }, (_, i) => same(i))
    expect(collapseUnchanged(rows, 2)).toEqual([{ type: 'fold', count: 7, rows }])
  })
})

describe('hunks', () => {
  const row = (kind: ParagraphRow['kind']): ParagraphRow => ({
    kind,
    oldIndex: null,
    newIndex: null,
    old: null,
    new: null,
  })

  it('numbers changed ranges with inclusive indexes and counts', () => {
    const rows = [row('same'), row('same'), row('added'), row('removed'), row('modified'), row('same'), row('same'), row('added')]
    expect(hunks(rows)).toEqual([
      { start: 2, end: 4, added: 1, removed: 1, modified: 1 },
      { start: 7, end: 7, added: 1, removed: 0, modified: 0 },
    ])
  })

  it('returns no hunks when nothing changed', () => {
    expect(hunks([row('same')])).toEqual([])
  })
})

describe('lineMark', () => {
  it('maps each kind to its mark', () => {
    const mark = (kind: ParagraphRow['kind']) => lineMark({ kind, oldIndex: null, newIndex: null, old: null, new: null })
    expect([mark('added'), mark('removed'), mark('modified'), mark('same')]).toEqual(['+', '−', '~', ''])
  })
})
