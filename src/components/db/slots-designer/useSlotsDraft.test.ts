import { describe, expect, it } from 'vitest'
import type { Slot } from '@/api/world'
import { defaultOptions, serializeOptions } from '@/db/slots'
import { useSlotsDraft } from './useSlotsDraft'

function slot(id: string, name: string, overrides: Partial<Slot> = {}): Slot {
  return {
    id,
    typeId: 't1',
    name,
    kind: 'TEXT',
    required: false,
    showInList: false,
    optionsJson: null,
    sort: 0,
    ...overrides,
  }
}

const base = [slot('s1', '全名', { required: true }), slot('s2', '年齡', { kind: 'NUMBER', optionsJson: '{"integer":true,"min":null,"max":null,"unit":"歲"}' })]

describe('useSlotsDraft', () => {
  it('builds rows from slots with parsed options and id keys', () => {
    const draft = useSlotsDraft(base)
    expect(draft.rows.value.map((r) => r.key)).toEqual(['s1', 's2'])
    expect(draft.rows.value[1].options).toEqual({ integer: true, min: null, max: null, unit: '歲' })
    expect(draft.dirty.value).toBe(false)
  })

  it('adds a row with a generated key, default name and options', () => {
    const draft = useSlotsDraft(base)
    const key = draft.add()
    const row = draft.rows.value.at(-1)!
    expect(row.key).toBe(key)
    expect(key.startsWith('new-')).toBe(true)
    expect(row).toMatchObject({ id: null, name: '新欄位', kind: 'TEXT', required: false, showInList: false })
    expect(draft.dirty.value).toBe(true)
  })

  it('generates unique keys for added rows', () => {
    const draft = useSlotsDraft()
    expect(draft.add()).not.toBe(draft.add())
  })

  it('adds a row of the given kind with its default options', () => {
    const draft = useSlotsDraft()
    draft.add('LIST')
    expect(draft.rows.value[0].kind).toBe('LIST')
    expect(draft.rows.value[0].options).toEqual(defaultOptions('LIST'))
  })

  it('updates the fields of a row', () => {
    const draft = useSlotsDraft(base)
    draft.update('s1', { name: '姓名', required: false, showInList: true })
    expect(draft.rows.value[0]).toMatchObject({ name: '姓名', required: false, showInList: true })
    expect(draft.dirty.value).toBe(true)
  })

  it('updates options of a row', () => {
    const draft = useSlotsDraft(base)
    draft.update('s2', { options: { integer: false, min: 0, max: null, unit: null } })
    expect(draft.rows.value[1].options).toEqual({ integer: false, min: 0, max: null, unit: null })
  })

  it('ignores an update for an unknown key', () => {
    const draft = useSlotsDraft(base)
    draft.update('nope', { name: 'x' })
    expect(draft.dirty.value).toBe(false)
  })

  it('changes the kind of a new row and resets its options', () => {
    const draft = useSlotsDraft()
    const key = draft.add()
    draft.update(key, { kind: 'SELECT' })
    expect(draft.rows.value[0].kind).toBe('SELECT')
    expect(draft.rows.value[0].options).toEqual(defaultOptions('SELECT'))
  })

  it('keeps explicit options when a new row changes kind with them', () => {
    const draft = useSlotsDraft()
    const key = draft.add()
    draft.update(key, { kind: 'IMAGE', options: { multiple: true } })
    expect(draft.rows.value[0].options).toEqual({ multiple: true })
  })

  it('never changes the kind of a saved row', () => {
    const draft = useSlotsDraft(base)
    draft.update('s1', { kind: 'NUMBER', options: { integer: true, min: null, max: null, unit: null } })
    expect(draft.rows.value[0].kind).toBe('TEXT')
    expect(draft.rows.value[0].options).toEqual({})
    expect(draft.dirty.value).toBe(false)
  })

  it('moves a row up and down and clamps at the ends', () => {
    const draft = useSlotsDraft([slot('a', 'A'), slot('b', 'B'), slot('c', 'C')])
    draft.move('b', -1)
    expect(draft.rows.value.map((r) => r.key)).toEqual(['b', 'a', 'c'])
    draft.move('b', -5)
    expect(draft.rows.value.map((r) => r.key)).toEqual(['b', 'a', 'c'])
    draft.move('c', 9)
    expect(draft.rows.value.map((r) => r.key)).toEqual(['b', 'a', 'c'])
    draft.move('a', 1)
    expect(draft.rows.value.map((r) => r.key)).toEqual(['b', 'c', 'a'])
  })

  it('ignores a move for an unknown key', () => {
    const draft = useSlotsDraft(base)
    draft.move('nope', 1)
    expect(draft.dirty.value).toBe(false)
  })

  it('removes a row', () => {
    const draft = useSlotsDraft(base)
    draft.remove('s1')
    expect(draft.rows.value.map((r) => r.key)).toEqual(['s2'])
    expect(draft.dirty.value).toBe(true)
  })

  it('ignores a remove for an unknown key', () => {
    const draft = useSlotsDraft(base)
    draft.remove('nope')
    expect(draft.rows.value).toHaveLength(2)
  })

  it('is dirty when the order changes and clean again when moved back', () => {
    const draft = useSlotsDraft(base)
    draft.move('s2', -1)
    expect(draft.dirty.value).toBe(true)
    draft.move('s2', 1)
    expect(draft.dirty.value).toBe(false)
  })

  it('is dirty when an option changes', () => {
    const draft = useSlotsDraft(base)
    draft.update('s2', { options: { integer: true, min: null, max: 9, unit: '歲' } })
    expect(draft.dirty.value).toBe(true)
  })

  it('is clean when an option is set to the same serialized value', () => {
    const draft = useSlotsDraft(base)
    draft.update('s2', { options: { integer: true, min: null, max: null, unit: ' 歲 ' } })
    expect(draft.dirty.value).toBe(false)
  })

  it('discards edits back to the baseline', () => {
    const draft = useSlotsDraft(base)
    draft.update('s1', { name: '改' })
    draft.add()
    draft.remove('s2')
    draft.discard()
    expect(draft.dirty.value).toBe(false)
    expect(draft.rows.value.map((r) => [r.key, r.name])).toEqual([
      ['s1', '全名'],
      ['s2', '年齡'],
    ])
  })

  it('rebases the baseline on reset', () => {
    const draft = useSlotsDraft(base)
    draft.update('s1', { name: '改' })
    draft.reset([slot('s1', '改')])
    expect(draft.dirty.value).toBe(false)
    expect(draft.rows.value).toHaveLength(1)
    draft.discard()
    expect(draft.rows.value[0].name).toBe('改')
  })

  it('reports an empty name', () => {
    const draft = useSlotsDraft(base)
    draft.update('s1', { name: '   ' })
    expect(draft.errors()).toEqual({ s1: '請輸入欄位名稱 Enter a field name' })
  })

  it('reports duplicate names on both rows', () => {
    const draft = useSlotsDraft(base)
    draft.update('s2', { name: '全名 ' })
    expect(draft.errors()).toEqual({ s1: '欄位名稱重複 Field name already in use', s2: '欄位名稱重複 Field name already in use' })
  })

  it('reports nothing for a valid draft', () => {
    expect(useSlotsDraft(base).errors()).toEqual({})
  })

  it('lists drafts with serialized options and trimmed names', () => {
    const draft = useSlotsDraft(base)
    draft.update('s1', { name: ' 姓名 ' })
    draft.add('TAGS')
    expect(draft.toDrafts()).toEqual([
      { id: 's1', name: '姓名', kind: 'TEXT', required: true, showInList: false, optionsJson: null },
      {
        id: 's2',
        name: '年齡',
        kind: 'NUMBER',
        required: false,
        showInList: false,
        optionsJson: serializeOptions('NUMBER', { integer: true, min: null, max: null, unit: '歲' }),
      },
      { id: null, name: '新欄位', kind: 'TAGS', required: false, showInList: false, optionsJson: null },
    ])
  })
})
