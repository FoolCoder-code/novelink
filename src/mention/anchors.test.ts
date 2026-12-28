import { describe, expect, it } from 'vitest'
import {
  anchorAt,
  replaceToken,
  storedParts,
  applyEdit,
  COUNT_PLACEHOLDERS,
  countableText,
  diffEdit,
  fromStored,
  insertMention,
  mapOffset,
  mentionRefs,
  refKey,
  relabelAnchors,
  retargetAnchor,
  stripStray,
  toStored,
  type AnchoredText,
  type ResolvedMap,
} from './anchors'

const O = ''
const C = ''
const token = (body: string) => `${O}${body}${C}`
const hero = { entryId: 'e1' }
const heroName = { status: 'ok', displayText: '林默', handle: 'hero', name: '林默', typeId: 't', entryId: 'e1' } as const
const resolved: ResolvedMap = { 'e:e1': heroName }

/** Builds a model from display text and [start, length] pairs, all with the hero ref. */
function model(display: string, ranges: [number, number][]): AnchoredText {
  return { display, anchors: ranges.map(([start, length]) => ({ start, length, ref: hero, missing: false })) }
}

function text(m: AnchoredText, i: number): string {
  const a = m.anchors[i]
  return m.display.slice(a.start, a.start + a.length)
}

describe('refKey and mentionRefs', () => {
  it('writes entry and alias value bodies', () => {
    expect(refKey({ entryId: 'e1' })).toBe('e:e1')
    expect(refKey({ entryId: 'e1', aliasValueId: 'v7' })).toBe('a:e1:v7')
  })

  it('rejects ids that would break the token grammar', () => {
    expect(() => refKey({ entryId: 'a:b' })).toThrow(RangeError)
    expect(() => refKey({ entryId: '' })).toThrow(RangeError)
    expect(() => refKey({ entryId: 'e1', aliasValueId: `v${O}` })).toThrow(RangeError)
    expect(() => refKey({ entryId: 'e1', aliasValueId: 'v:1' })).toThrow(RangeError)
  })

  it('lists distinct valid refs and skips malformed bodies, including the retired four-part alias form', () => {
    const stored = `見 ${token('e:e1')} 與 ${token('a:e1:v2')} 又 ${token('e:e1')} ${token('x')} ${token('a:e1:r9:2')}`
    expect(mentionRefs(stored)).toEqual([{ entryId: 'e1' }, { entryId: 'e1', aliasValueId: 'v2' }])
  })
})

describe('fromStored', () => {
  it('shows resolved names and records their anchors', () => {
    const m = fromStored(`見 ${token('e:e1')} 後`, resolved)
    expect(m.display).toBe('見 林默 後')
    expect(m.anchors).toEqual([{ start: 2, length: 2, ref: hero, missing: false }])
  })

  it('keeps plain text and legacy literal @handle text as typed', () => {
    const m = fromStored('見 @hero 與 @ann:徒弟:bob', resolved)
    expect(m.display).toBe('見 @hero 與 @ann:徒弟:bob')
    expect(m.anchors).toEqual([])
  })

  it('shows a pending placeholder until the ref is resolved', () => {
    const m = fromStored(token('e:e1'), {}, { pending: '…', entryMissing: 'x', aliasMissing: 'y', relationMissing: 'z', slotMissing: 'w' })
    expect(m.display).toBe('…')
    expect(m.anchors[0]).toMatchObject({ start: 0, length: 1, missing: false })
  })

  it('keeps a missing ref as an anchor with its last known text or the placeholder', () => {
    const gone = { status: 'entryMissing', displayText: '', handle: '', name: '', typeId: '', entryId: 'e2' } as const
    const m = fromStored(`甲${token('e:e2')}乙`, { 'e:e2': gone })
    expect(m.display).toBe('甲〔已刪除條目〕乙')
    expect(m.anchors[0]).toMatchObject({ start: 1, missing: true })
    const last = fromStored(token('e:e2'), { 'e:e2': { ...gone, displayText: '舊名' } })
    expect(last.display).toBe('舊名')
  })

  it('marks a removed alias as missing and shows its placeholder', () => {
    const gone = { status: 'aliasMissing', displayText: '', handle: 'hero', name: '林默', typeId: 't', entryId: 'e1' } as const
    const m = fromStored(token('a:e1:v1'), { 'a:e1:v1': gone })
    expect(m.display).toBe('〔已刪除別名〕')
    expect(m.anchors[0].missing).toBe(true)
  })

  it('shows the body of a token that does not parse as plain text and drops stray markers', () => {
    const m = fromStored(`a${token('bogus')}b${O}c${C}`, resolved)
    expect(m.display).toBe('abogusbc')
    expect(m.anchors).toEqual([])
  })
})

describe('toStored', () => {
  it('emits a token for each anchor and keeps plain text', () => {
    const m = fromStored(`見 ${token('e:e1')} 後`, resolved)
    expect(toStored(m.display, m.anchors)).toBe(`見 ${token('e:e1')} 後`)
  })

  it('strips stray private-use characters from plain text', () => {
    expect(toStored(`a${O}b${C}c`, [])).toBe('abc')
    expect(stripStray(`${O}x`)).toBe('x')
  })

  it('round-trips a stored string with alias and entry tokens', () => {
    const stored = `${token('e:e1')}與${token('a:e1:v2')}`
    const m = fromStored(stored, { ...resolved, 'a:e1:v2': { ...heroName, displayText: '甲' } })
    expect(m.display).toBe('林默與甲')
    expect(toStored(m.display, m.anchors)).toBe(stored)
  })

  it('sorts anchors before emitting', () => {
    const m = model('林默 林默', [
      [3, 2],
      [0, 2],
    ])
    expect(toStored(m.display, m.anchors)).toBe(`${token('e:e1')} ${token('e:e1')}`)
  })
})

describe('diffEdit', () => {
  it('finds the single changed range by common prefix and suffix', () => {
    expect(diffEdit('abcd', 'abXYd')).toEqual({ start: 2, oldEnd: 3, newEnd: 4 })
    expect(diffEdit('abc', 'abc')).toEqual({ start: 3, oldEnd: 3, newEnd: 3 })
    expect(diffEdit('abc', 'a')).toEqual({ start: 1, oldEnd: 3, newEnd: 1 })
  })

  it('uses the caret to place an insertion inside a repeated run', () => {
    expect(diffEdit('林默林', '林默林默林', 4)).toEqual({ start: 2, oldEnd: 2, newEnd: 4 })
    expect(diffEdit('林默林', '林默林默林')).toEqual({ start: 3, oldEnd: 3, newEnd: 5 })
  })

  it('uses the caret to place a deletion at the caret', () => {
    expect(diffEdit('aaa', 'aa', 1)).toEqual({ start: 1, oldEnd: 2, newEnd: 1 })
  })
})

describe('applyEdit', () => {
  it('shifts anchors after an insertion before them', () => {
    const m = model('林默x', [[0, 2]])
    const next = applyEdit(m, 'ab林默x', 2)
    expect(next.display).toBe('ab林默x')
    expect(next.anchors).toEqual([{ start: 2, length: 2, ref: hero, missing: false }])
  })

  it('keeps an anchor when text is typed right after it', () => {
    const m = model('林默', [[0, 2]])
    const next = applyEdit(m, '林默x', 3)
    expect(next.anchors).toEqual([{ start: 0, length: 2, ref: hero, missing: false }])
  })

  it('turns an anchor into plain text when typing inside it', () => {
    const m = model('林默', [[0, 2]])
    const next = applyEdit(m, '林x默', 2)
    expect(next.display).toBe('林x默')
    expect(next.anchors).toEqual([])
  })

  it('shifts anchors after a deletion before them and drops one that is deleted', () => {
    const m = model('ab林默cd林默', [
      [2, 2],
      [6, 2],
    ])
    const shifted = applyEdit(m, 'b林默cd林默', 0)
    expect(shifted.display).toBe('b林默cd林默')
    expect(shifted.anchors[0].start).toBe(1)
    const dropped = applyEdit(m, 'ab林默cd', 6)
    expect(dropped.anchors).toEqual([{ start: 2, length: 2, ref: hero, missing: false }])
  })

  it('drops both anchors when one replacement spans them', () => {
    const m = model('林默和林默', [
      [0, 2],
      [3, 2],
    ])
    const next = applyEdit(m, '甲', 1)
    expect(next.display).toBe('甲')
    expect(next.anchors).toEqual([])
  })

  it('keeps adjacent anchors when an edit touches only the text between them', () => {
    const m = model('林默王', [
      [0, 2],
      [2, 1],
    ])
    const next = applyEdit(m, '林默甲王', 3)
    expect(next.anchors.map((a) => [a.start, a.length])).toEqual([
      [0, 2],
      [3, 1],
    ])
    expect(text(next, 1)).toBe('王')
  })

  it('treats the empty text as a deletion of everything', () => {
    const m = model('林默', [[0, 2]])
    expect(applyEdit(m, '', 0)).toEqual({ display: '', anchors: [] })
  })

  it('returns the same model when nothing changed', () => {
    const m = model('林默', [[0, 2]])
    expect(applyEdit(m, '林默', 2)).toBe(m)
  })

  it('strips private-use characters from a paste and moves the caret with them', () => {
    const m = model('林默', [[0, 2]])
    const next = applyEdit(m, `林默${O}@x${C}`, 6)
    expect(next.display).toBe('林默@x')
    expect(next.anchors).toEqual([{ start: 0, length: 2, ref: hero, missing: false }])
  })

  it('keeps a pasted @ as plain text', () => {
    const next = applyEdit({ display: '', anchors: [] }, 'mail@hero.com', 13)
    expect(next).toEqual({ display: 'mail@hero.com', anchors: [] })
  })

  it('applies only the composed result when the intermediate states are skipped', () => {
    const m = model('林默 ', [[0, 2]])
    const composed = applyEdit(m, '林默 ni', 5)
    const direct = applyEdit(m, '林默 你好', 5)
    expect(composed.anchors).toEqual(direct.anchors)
    expect(composed.display).toBe('林默 ni')
    expect(direct.display).toBe('林默 你好')
  })

  it('round-trips display text through undo and redo', () => {
    const m0 = model('見林默後', [[1, 2]])
    const m1 = applyEdit(m0, '見林默後!', 5)
    const m2 = applyEdit(m1, '見林默後', 4)
    const m3 = applyEdit(m2, '見林默後!', 5)
    expect([m1.display, m2.display, m3.display]).toEqual(['見林默後!', '見林默後', '見林默後!'])
    expect(m2.anchors).toEqual(m0.anchors)
    expect(m3.anchors).toEqual(m1.anchors)
  })

  it('makes an undo that restores a dropped anchor stay plain text', () => {
    const m0 = model('見林默後', [[1, 2]])
    const dropped = applyEdit(m0, '見林x後', 3)
    const undone = applyEdit(dropped, '見林默後', 4)
    expect(undone.display).toBe('見林默後')
    expect(undone.anchors).toEqual([])
  })
})

describe('insertMention', () => {
  it('creates an anchor over the inserted text and shifts later anchors', () => {
    const m = model('@ 王', [[2, 1]])
    const next = insertMention(m, { start: 0, end: 1 }, hero, '林默')
    expect(next.display).toBe('林默 王')
    expect(next.anchors).toEqual([
      { start: 0, length: 2, ref: hero, missing: false },
      { start: 3, length: 1, ref: hero, missing: false },
    ])
  })

  it('replaces the typed trigger text that was inside the range', () => {
    const next = insertMention({ display: '見@ha', anchors: [] }, { start: 1, end: 4 }, hero, '林默')
    expect(next.display).toBe('見林默')
    expect(toStored(next.display, next.anchors)).toBe(`見${token('e:e1')}`)
  })

  it('rejects an empty name and a range outside the text', () => {
    expect(() => insertMention({ display: 'x', anchors: [] }, { start: 0, end: 0 }, hero, '')).toThrow(RangeError)
    expect(() => insertMention({ display: 'x', anchors: [] }, { start: 0, end: 5 }, hero, 'y')).toThrow(RangeError)
  })
})

describe('retargetAnchor and relabelAnchors', () => {
  it('swaps the ref and text of one anchor and shifts the rest', () => {
    const m = model('林默和林默', [
      [0, 2],
      [3, 2],
    ])
    const alias = { entryId: 'e1', aliasValueId: 'v1' }
    const next = retargetAnchor(m, 0, alias, '甲')
    expect(next.display).toBe('甲和林默')
    expect(next.anchors[0]).toEqual({ start: 0, length: 1, ref: alias, missing: false })
    expect(next.anchors[1].start).toBe(2)
  })

  it('refreshes text from resolutions and keeps unresolved anchors', () => {
    const m = model('林默和沈舟', [
      [0, 2],
      [3, 2],
    ])
    m.anchors[1] = { ...m.anchors[1], ref: { entryId: 'e9' } }
    const gone = { status: 'entryMissing', displayText: '', handle: '', name: '', typeId: '', entryId: 'e1' } as const
    const next = relabelAnchors(m, { 'e:e1': { ...heroName, displayText: '默' } })
    expect(next.display).toBe('默和沈舟')
    const broken = relabelAnchors(m, { 'e:e1': gone })
    expect(broken.display).toBe('〔已刪除條目〕和沈舟')
    expect(broken.anchors[0].missing).toBe(true)
    expect(broken.anchors[1].missing).toBe(false)
  })
})

describe('anchorAt, mapOffset and countableText', () => {
  it('finds the anchor covering an offset, start inclusive and end exclusive', () => {
    const m = model('林默王', [[0, 2]])
    expect(anchorAt(m, 0)).toBe(0)
    expect(anchorAt(m, 1)).toBe(0)
    expect(anchorAt(m, 2)).toBe(-1)
  })

  it('maps an offset through an edit', () => {
    const edit = { start: 2, oldEnd: 4, newEnd: 3 }
    expect(mapOffset(edit, 1)).toBe(1)
    expect(mapOffset(edit, 3)).toBe(3)
    expect(mapOffset(edit, 5)).toBe(4)
  })

  it('counts a mention as its displayed text', () => {
    expect(countableText(`見${token('e:e1')}後`, resolved)).toBe('見林默後')
    expect(countableText('見@hero後')).toBe('見@hero後')
  })
})

describe('long text', () => {
  it('handles 10k characters with 1000 anchors within a generous time bound', () => {
    const unit = `字${token('e:e1')}`
    const stored = unit.repeat(1000) + '尾'.repeat(1000)
    const started = performance.now()
    const m = fromStored(stored, resolved)
    expect(m.display.length).toBe(1000 * 3 + 1000)
    expect(m.anchors).toHaveLength(1000)
    const edited = applyEdit(m, `開${m.display}`, 1)
    expect(edited.anchors).toHaveLength(1000)
    expect(edited.anchors[0].start).toBe(2)
    expect(toStored(edited.display, edited.anchors)).toBe(`開${stored}`)
    expect(performance.now() - started).toBeLessThan(1000)
  })
})

describe('storedParts and replaceToken', () => {
  const token = (body: string) => `${body}`

  it('splits a stored string into runs and refs, starting and ending with a run', () => {
    const stored = `見${token('e:h')}後${token('a:h:v')}`
    expect(storedParts(stored)).toEqual([
      { text: '見' },
      { ref: { entryId: 'h' } },
      { text: '後' },
      { ref: { entryId: 'h', aliasValueId: 'v' } },
      { text: '' },
    ])
  })

  it('keeps an invalid token as plain text', () => {
    expect(storedParts(`x${token('e:')}y`)).toEqual([{ text: 'xe:y' }])
  })

  it('replaces the token at the index only, counting valid tokens', () => {
    const stored = `${token('e:h')}${token('bad')}${token('e:a')}`
    expect(replaceToken(stored, 1, { entryId: 'b', aliasValueId: 'v' })).toBe(
      `${token('e:h')}${token('bad')}${token('a:b:v')}`,
    )
  })
})

describe('slot links', () => {
  const age = { entryId: 'e1', slotId: 's1' }
  const ageKey = 's:e1:s1'
  const field = (r: Partial<ResolvedMap[string]>): ResolvedMap => ({ [ageKey]: { ...heroName, ...r } })

  it('writes and reads the field body', () => {
    expect(refKey(age)).toBe(ageKey)
    expect(mentionRefs(`她${token(ageKey)}了`)).toEqual([age])
    expect(toStored(fromStored(token(ageKey)).display, fromStored(token(ageKey)).anchors)).toBe(token(ageKey))
  })

  it('shows the value, or the field name marked empty', () => {
    expect(fromStored(token(ageKey), field({ displayText: '17 歲' })).display).toBe('17 歲')
    const empty = fromStored(token(ageKey), field({ displayText: '年齡', empty: true }))
    expect(empty.display).toBe('年齡')
    expect(empty.anchors[0]).toMatchObject({ empty: true, missing: false })
  })

  it('counts an empty field, and one whose kind is not shown, as no words', () => {
    expect(countableText(`她${token(ageKey)}`, field({ displayText: '年齡', empty: true }), COUNT_PLACEHOLDERS)).toBe('她')
    expect(countableText(`她${token(ageKey)}`, field({ displayText: '17 歲' }), COUNT_PLACEHOLDERS)).toBe('她17 歲')
    expect(countableText(`她${token(ageKey)}`, field({ status: 'slotMissing', displayText: '簡介' }), COUNT_PLACEHOLDERS)).toBe('她')
  })

  it('shows a removed field as broken, by its last known name or a placeholder', () => {
    const gone = fromStored(token(ageKey), field({ status: 'slotMissing', displayText: '' }))
    expect(gone.display).toBe('〔已刪除欄位〕')
    expect(gone.anchors[0]?.missing).toBe(true)
    expect(fromStored(token(ageKey), field({ status: 'slotMissing', displayText: '年齡' })).display).toBe('年齡')
  })
})

