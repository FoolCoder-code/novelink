import { describe, expect, it } from 'vitest'
import { toStored, type AnchoredText } from './anchors'
import { gapsOf, literalOf, storedOf } from './literal'

const O = '\uE000'
const C = '\uE001'

describe('literalOf', () => {
  it('writes the handle in braces for an entry', () => {
    expect(literalOf('hero')).toBe('{{hero}}')
  })

  it('always writes the index, with the source first and the holder last', () => {
    expect(literalOf('bob', { head: '師徒', other: 'ann', idx: 1 })).toBe('{{ann:師徒:bob:1}}')
    expect(literalOf('mira', { head: 'title', other: 'hero', idx: 12 })).toBe('{{hero:title:mira:12}}')
  })
})

describe('gapsOf and storedOf', () => {
  const model: AnchoredText = {
    display: '見@hero後@ann:師徒:x:2末',
    anchors: [
      { start: 1, length: 5, ref: { entryId: 'h' }, missing: false },
      { start: 7, length: 11, ref: { entryId: 'a', aliasValueId: 'v' }, missing: false },
    ],
  }

  it('gives one run more than the anchors, around them', () => {
    expect(gapsOf(model)).toEqual(['見', '後', '末'])
  })

  it('rebuilds the stored text the same way toStored does', () => {
    const runs = gapsOf(model)
    expect(storedOf(runs, model.anchors)).toBe(toStored(model.display, model.anchors))
    expect(storedOf(runs, model.anchors)).toBe(`見${O}e:h${C}後${O}a:a:v${C}末`)
  })

  it('keeps tokens that a converted run already holds', () => {
    expect(storedOf([`x${O}e:h${C}`], [])).toBe(`x${O}e:h${C}`)
  })
})
