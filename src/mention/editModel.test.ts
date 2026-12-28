import { describe, expect, it } from 'vitest'
import type { DerivedAlias } from '@/api/timeline'
import { refKey, type Anchor, type Placeholders } from './anchors'
import { editModelOf, literalFor, unanchorBeforeColon, type Literal } from './literal'

const P: Placeholders = { pending: '〔解析中〕', entryMissing: '〔已刪除條目〕', aliasMissing: '〔已刪除別名〕', relationMissing: '〔已刪除關係〕', slotMissing: '〔已刪除欄位〕' }
const ALIAS: DerivedAlias = {
  key: 'k',
  relationId: 'r',
  side: 'source',
  otherEntryId: 'e2',
  otherHandle: 'ann',
  head: '師徒',
  values: [
    { id: 'v1', text: '師父', sort: 1 },
    { id: 'v2', text: '徒弟', sort: 2 },
  ],
  valueIds: ['v1', 'v2'], aliasesEnabled: true,
}

const ok = { status: 'ok', displayText: null, handle: 'hero', name: '林默', typeId: 't', entryId: 'e1', literal: null, slot: null } as const

describe('literalFor', () => {
  it('writes the handle for an entry and shows its name', () => {
    expect(literalFor({ entryId: 'e1' }, ok, [], P)).toEqual({ text: '{{hero}}', shown: '林默' })
  })

  it('writes the indexed literal for an alias value', () => {
    const got = literalFor({ entryId: 'e1', aliasValueId: 'v2' }, ok, [ALIAS], P)
    expect(got).toEqual({ text: '{{ann:師徒:hero:2}}', shown: '林默' })
  })

  it('takes the literal of a relation reference from the backend', () => {
    const ref = { entryId: 'e1', relation: { id: 'r', part: 'kind' } } as const
    expect(literalFor(ref, { ...ok, displayText: '師徒', literal: '{{ann:師徒}}' }, [], P)).toEqual({ text: '{{ann:師徒}}', shown: '師徒' })
    expect(literalFor(ref, { ...ok, status: 'relationMissing' }, [], P)).toEqual({ text: null, shown: '〔已刪除關係〕' })
  })

  it('takes the literal of a field reference from the backend, and keeps no entry literal for it', () => {
    const ref = { entryId: 'e1', slotId: 's1' }
    const field = { ...ok, literal: '{{hero.年齡}}', slot: { name: '年齡', kind: 'NUMBER', optionsJson: null, valueJson: '17' } } as const
    expect(literalFor(ref, field, [], P).text).toBe('{{hero.年齡}}')
    expect(literalFor(ref, { ...ok, status: 'slotMissing' }, [], P)).toEqual({ text: null, shown: '〔已刪除欄位〕' })
  })

  it('has no literal when the alias value is unknown', () => {
    expect(literalFor({ entryId: 'e1', aliasValueId: 'zz' }, ok, [ALIAS], P).text).toBeNull()
  })

  it('shows the placeholder for a removed entry', () => {
    const gone = { ...ok, status: 'entryMissing', name: null, handle: null } as const
    expect(literalFor({ entryId: 'e1' }, gone, [], P)).toEqual({ text: null, shown: '〔已刪除條目〕' })
  })

  it('shows the pending placeholder when nothing is known yet', () => {
    const pending = { ...ok, displayText: null, name: null } as const
    expect(literalFor({ entryId: 'e1' }, pending, [], P).shown).toBe('〔解析中〕')
  })
})

describe('unanchorBeforeColon', () => {
  it('reverts an anchor that a colon follows', () => {
    const model = {
      display: '@hero: x @ann',
      anchors: [
        { start: 0, length: 5, ref: { entryId: 'e1' }, missing: false },
        { start: 9, length: 4, ref: { entryId: 'e2' }, missing: false },
      ],
    }
    const kept = unanchorBeforeColon(model).anchors
    expect(kept.map((a) => a.start)).toEqual([9])
  })

  it('keeps anchors that no colon follows', () => {
    const model = { display: 'x', anchors: [{ start: 0, length: 1, ref: { entryId: 'e1' }, missing: false }] }
    expect(unanchorBeforeColon(model).anchors).toHaveLength(1)
  })
})

describe('editModelOf', () => {
  const ref = { entryId: 'e1' }
  const token = () => `${refKey(ref)}`
  const shown: Anchor[] = [{ start: 2, length: 2, ref, missing: false }]
  const literals = new Map<string, Literal>([[refKey(ref), { text: '@hero', shown: '林默' }]])

  it('turns each token into an anchor with its literal text', () => {
    const { model } = editModelOf(`hi ${token()}`, shown, literals)
    expect(model.display).toBe('hi @hero')
    expect(model.anchors).toEqual([{ start: 3, length: 5, ref: { entryId: 'e1' }, missing: false }])
  })

  it('maps a caret in plain text to the same offset', () => {
    expect(editModelOf(`hi ${token()}`, shown, literals, 1).caret).toBe(1)
  })

  it('puts a caret in the left half of a token before its literal', () => {
    const leading = `${token()} x`
    expect(editModelOf(leading, shown, literals, 0).caret).toBe(0)
  })

  it('puts a caret in the right half of a token after its literal', () => {
    const leading = `${token()} x`
    expect(editModelOf(leading, shown, literals, 2).caret).toBe(5)
  })

  it('shows the shown text when the reference has no literal', () => {
    const { model } = editModelOf(token(), shown, new Map([[refKey(ref), { text: null, shown: '林默' }]]))
    expect(model.display).toBe('林默')
    expect(model.anchors[0]).toMatchObject({ start: 0, length: 2 })
  })

  it('leaves the caret undefined when no offset is given', () => {
    expect(editModelOf(token(), shown, literals).caret).toBeUndefined()
  })
})
