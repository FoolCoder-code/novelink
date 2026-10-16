import type { SlotKind } from '@/api/world'
import { describe, expect, it } from 'vitest'
import {
  defaultOptions,
  newChoiceId,
  parseOptions,
  serializeOptions,
  type Options,
} from './slots'

const ALL_KINDS: SlotKind[] = [
  'TEXT', 'LONG_TEXT', 'NUMBER', 'DATE', 'SELECT', 'MULTI_SELECT',
  'TAGS', 'RELATION', 'LIST', 'TABLE', 'IMAGE',
]

describe('defaultOptions', () => {
  it.each([
    ['TEXT', {}],
    ['LONG_TEXT', {}],
    ['TAGS', {}],
    ['DATE', {}],
    ['NUMBER', { integer: false, min: null, max: null, unit: null }],
    ['SELECT', { choices: [] }],
    ['MULTI_SELECT', { choices: [] }],
    ['RELATION', { targetTypeId: null, multiple: false }],
    ['TABLE', { columns: [], defaultView: 'table' }],
    ['IMAGE', { multiple: false }],
    ['LIST', {
      itemFields: [
        { id: 'date', name: '日期', kind: 'DATE', options: {} },
        { id: 'text', name: '文字', kind: 'TEXT', options: {} },
      ],
    }],
  ])('%s', (kind, expected) => {
    expect(defaultOptions(kind as SlotKind)).toEqual(expected)
  })

  it('returns a fresh object each call', () => {
    const a = defaultOptions('LIST')
    a.itemFields.push({ id: 'x', name: 'x', kind: 'TEXT', options: {} })
    expect(defaultOptions('LIST').itemFields).toHaveLength(2)
  })
})

describe('options round trip', () => {
  const samples: [SlotKind, Options][] = [
    ['NUMBER', { integer: true, min: 0, max: 150, unit: '歲' }],
    ['NUMBER', { integer: false, min: null, max: 1.5, unit: null }],
    ['SELECT', { choices: [{ id: 'a', label: '存活' }, { id: 'b', label: '死亡' }] }],
    ['MULTI_SELECT', { choices: [{ id: 'c1', label: '沉默' }] }],
    ['RELATION', { targetTypeId: 't1', multiple: true }],
    ['RELATION', { targetTypeId: null, multiple: false }],
    ['LIST', {
      itemFields: [
        { id: 'when', name: '時間', kind: 'DATE', options: {} },
        { id: 'n', name: '數', kind: 'NUMBER', options: { integer: true, min: null, max: null, unit: null } },
        { id: 'st', name: '狀態', kind: 'SELECT', options: { choices: [{ id: 's1', label: '持有' }] } },
        { id: 'rel', name: '關聯', kind: 'RELATION', options: { targetTypeId: 't2', multiple: false } },
      ],
    }],
    ['TABLE', { columns: [], defaultView: 'cards' }],
    ['TABLE', {
      columns: [{ id: 'item', name: '物品', kind: 'RELATION', options: { targetTypeId: 't3', multiple: false } }],
      defaultView: 'list',
    }],
    ['IMAGE', { multiple: true }],
    ['IMAGE', { multiple: false }],
  ]

  it.each(samples)('%s survives serialize then parse', (kind, options) => {
    const json = serializeOptions(kind, options)
    expect(parseOptions(kind, json)).toEqual(options)
  })

  it.each(['TEXT', 'LONG_TEXT', 'TAGS', 'DATE'] as SlotKind[])('serializeOptions returns null for %s', (kind) => {
    expect(serializeOptions(kind, {})).toBeNull()
  })

  it('serializes non-empty kinds to JSON text', () => {
    expect(serializeOptions('IMAGE', { multiple: true })).toBe('{"multiple":true}')
  })
})

describe('parseOptions tolerance', () => {
  it.each(ALL_KINDS)('%s: null, undefined-like and empty input give the default', (kind) => {
    expect(parseOptions(kind, null)).toEqual(defaultOptions(kind))
    expect(parseOptions(kind, '')).toEqual(defaultOptions(kind))
  })

  it.each(ALL_KINDS)('%s: invalid JSON gives the default', (kind) => {
    expect(() => parseOptions(kind, '{not json')).not.toThrow()
    expect(parseOptions(kind, '{not json')).toEqual(defaultOptions(kind))
  })

  it.each(ALL_KINDS)('%s: a JSON non-object gives the default', (kind) => {
    expect(parseOptions(kind, '42')).toEqual(defaultOptions(kind))
    expect(parseOptions(kind, '["a"]')).toEqual(defaultOptions(kind))
    expect(parseOptions(kind, 'null')).toEqual(defaultOptions(kind))
  })

  it('NUMBER: wrong types fall back per field', () => {
    expect(parseOptions('NUMBER', '{"integer":"yes","min":"1","max":null,"unit":42}')).toEqual({
      integer: false, min: null, max: null, unit: null,
    })
  })

  it('NUMBER: non-finite bounds become null and unit is trimmed', () => {
    expect(parseOptions('NUMBER', '{"min":1e999,"max":3,"unit":"  歲 "}')).toEqual({
      integer: false, min: null, max: 3, unit: '歲',
    })
    expect(parseOptions('NUMBER', '{"unit":"   "}').unit).toBeNull()
  })

  it('SELECT: drops invalid, empty-id and duplicate choices', () => {
    const json = JSON.stringify({
      choices: [{ id: 'a', label: 'A' }, { id: '', label: 'x' }, 'bad', { id: 'a', label: 'dup' }, { id: 'b' }],
    })
    expect(parseOptions('SELECT', json)).toEqual({
      choices: [{ id: 'a', label: 'A' }, { id: 'b', label: '' }],
    })
  })

  it('SELECT: non-array choices give an empty list', () => {
    expect(parseOptions('MULTI_SELECT', '{"choices":"x"}')).toEqual({ choices: [] })
  })

  it('RELATION: wrong types fall back', () => {
    expect(parseOptions('RELATION', '{"targetTypeId":7,"multiple":"true"}')).toEqual({
      targetTypeId: null, multiple: false,
    })
  })

  it('TABLE: unknown view falls back to table', () => {
    expect(parseOptions('TABLE', '{"defaultView":"grid"}')).toEqual({ columns: [], defaultView: 'table' })
  })

  it('LIST: sub-fields with unknown kind or bad id are dropped', () => {
    const json = JSON.stringify({
      itemFields: [
        { id: 'ok', name: '好', kind: 'TEXT' },
        { id: 'bad', name: '壞', kind: 'TABLE' },
        { id: '', name: '空', kind: 'TEXT' },
        { id: 'ok', name: '重複', kind: 'NUMBER' },
        'junk',
      ],
    })
    expect(parseOptions('LIST', json)).toEqual({
      itemFields: [{ id: 'ok', name: '好', kind: 'TEXT', options: {} }],
    })
  })

  it('LIST: a non-array itemFields gives the default fields', () => {
    expect(parseOptions('LIST', '{"itemFields":5}')).toEqual(defaultOptions('LIST'))
  })

  it('TABLE: sub-field options are cleaned with their own kind', () => {
    const json = JSON.stringify({
      columns: [{ id: 'n', name: '數', kind: 'NUMBER', options: { integer: 1, unit: '張' } }],
    })
    expect(parseOptions('TABLE', json)).toEqual({
      columns: [{ id: 'n', name: '數', kind: 'NUMBER', options: { integer: false, min: null, max: null, unit: '張' } }],
      defaultView: 'table',
    })
  })
})

describe('newChoiceId', () => {
  it('returns distinct non-empty ids', () => {
    const ids = new Set(Array.from({ length: 50 }, () => newChoiceId()))
    expect(ids.size).toBe(50)
    expect([...ids].every((id) => id.length > 0)).toBe(true)
  })
})
