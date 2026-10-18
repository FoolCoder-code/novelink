import { describe, expect, it } from 'vitest'
import type { EntrySummary } from '@/api/summary'
import type { DerivedAlias } from '@/api/timeline'
import { aliasByKey, entryItems, keyItems, valueItems } from './pickItems'

const summary = (id: string, name: string, handle: string) => ({ id, name, handle }) as EntrySummary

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
  valueIds: ['v1', 'v2'],
  aliasesEnabled: true,
}

describe('entryItems', () => {
  const list = [summary('e1', '林默', 'hero'), summary('e2', 'Ann Lee', 'ann')]

  it('matches the name or the handle without case, ignoring spaces around the query', () => {
    expect(entryItems(list, ' ANN ').map((i) => i.key)).toEqual(['e2'])
    expect(entryItems(list, '林').map((i) => i.key)).toEqual(['e1'])
  })

  it('writes the handle literal and opens the keys stage on pick', () => {
    const [item] = entryItems(list, 'hero')
    expect(item).toMatchObject({
      label: '林默',
      text: '@hero',
      ref: { entryId: 'e1' },
      next: { stage: 'keys', handle: 'hero', ref: { entryId: 'e1' } },
    })
  })

  it('returns nothing when no entry matches', () => {
    expect(entryItems(list, 'zzz')).toEqual([])
  })
})

describe('keyItems', () => {
  it('leaves out keys whose relation has its aliases off', () => {
    const friend = { ...ALIAS, head: '朋友', aliasesEnabled: true }
    const items = keyItems('e1', 'hero', [{ ...ALIAS, aliasesEnabled: false }, friend], '', '主要')
    expect(items.map((item) => item.key)).toEqual(['self', '朋友:ann'])
  })

  it('lists the entry itself first, with the primary detail', () => {
    const [self] = keyItems('e1', 'hero', [ALIAS], '', '主要')
    expect(self).toEqual({ key: 'self', label: '@hero', detail: '主要', text: '@hero', ref: { entryId: 'e1' } })
  })

  it('lists alias keys that start with the query, each with its values as detail', () => {
    const keys = keyItems('e1', 'hero', [ALIAS], '師', '主要').slice(1)
    expect(keys).toEqual([
      {
        key: '師徒:ann',
        label: '師徒:ann',
        detail: '師父、徒弟',
        text: '@hero:師徒:ann:',
        next: { stage: 'values', handle: 'hero', key: '師徒:ann' },
      },
    ])
  })

  it('lists nothing when the entry has no alias keys', () => {
    expect(keyItems('e1', 'hero', [], '', '主要')).toEqual([])
  })

  it('drops alias keys that do not match the query', () => {
    expect(keyItems('e1', 'hero', [ALIAS], 'x', '主要')).toHaveLength(1)
  })
})

describe('valueItems', () => {
  it('numbers the values from one', () => {
    const items = valueItems('e1', 'hero', ALIAS, '')
    expect(items.map((i) => [i.detail, i.text])).toEqual([
      ['1', '@hero:師徒:ann:1'],
      ['2', '@hero:師徒:ann:2'],
    ])
    expect(items[1].ref).toEqual({ entryId: 'e1', aliasValueId: 'v2' })
  })

  it('keeps only the values whose number starts with the query', () => {
    expect(valueItems('e1', 'hero', ALIAS, '2').map((i) => i.key)).toEqual(['v2'])
  })

  it('drops blank values but keeps the number of each remaining value', () => {
    const alias = { ...ALIAS, values: [{ id: 'v0', text: '  ', sort: 0 }, ...ALIAS.values] }
    const items = valueItems('e1', 'hero', alias, '')
    expect(items.map((i) => [i.key, i.detail])).toEqual([
      ['v1', '2'],
      ['v2', '3'],
    ])
  })

  it('returns nothing without an alias', () => {
    expect(valueItems('e1', 'hero', undefined, '')).toEqual([])
  })
})

describe('aliasByKey', () => {
  it('finds the alias by its key without case', () => {
    expect(aliasByKey([ALIAS], '師徒:ANN')).toBe(ALIAS)
  })

  it('finds nothing for an unknown key', () => {
    expect(aliasByKey([ALIAS], '朋友:ann')).toBeUndefined()
  })

  it('finds nothing for an alias whose relation has its aliases off', () => {
    expect(aliasByKey([{ ...ALIAS, aliasesEnabled: false }], '師徒:ann')).toBeUndefined()
  })
})
