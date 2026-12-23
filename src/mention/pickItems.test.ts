import { describe, expect, it } from 'vitest'
import type { EntrySummary } from '@/api/summary'
import type { DerivedAlias } from '@/api/timeline'
import { entryItems, keyItems, linkByKey, valueItems } from './pickItems'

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

  it('writes the handle literal, with the relations for a colon to open', () => {
    const [item] = entryItems(list, 'hero')
    expect(item).toMatchObject({
      label: '林默',
      text: '{{hero}}',
      detail: '{{hero}}',
      ref: { entryId: 'e1' },
      next: { stage: 'keys', handle: 'hero', ref: { entryId: 'e1' } },
    })
  })

  it('returns nothing when no entry matches', () => {
    expect(entryItems(list, 'zzz')).toEqual([])
  })
})

describe('keyItems', () => {
  const LINK = { holder: 'bob', name: 'Bob', alias: ALIAS }

  it('lists the entry itself first, with the primary detail', () => {
    const [self] = keyItems('e1', 'ann', [LINK], '', '主要')
    expect(self).toEqual({ key: 'self', label: '{{ann}}', detail: '主要', text: '{{ann}}', ref: { entryId: 'e1' } })
  })

  it('lists kind and holder keys that start with the query, each with its values as detail', () => {
    const keys = keyItems('e1', 'ann', [LINK], '師', '主要').slice(1)
    expect(keys).toEqual([
      {
        key: '師徒:bob',
        label: '師徒:bob',
        detail: 'Bob、師父、徒弟',
        text: '{{ann:師徒:bob:}}',
        next: { stage: 'values', handle: 'bob', key: '師徒:ann' },
      },
    ])
  })

  it('lists nothing when the entry has no relation links', () => {
    expect(keyItems('e1', 'ann', [], '', '主要')).toEqual([])
  })

  it('drops keys that do not match the query', () => {
    expect(keyItems('e1', 'ann', [LINK], 'x', '主要')).toHaveLength(1)
  })

  it('keeps the relations with one entry together, then orders them by kind', () => {
    const link = (holder: string, name: string, head: string) => ({ holder, name, alias: { ...ALIAS, head } })
    const keys = keyItems('e1', 'ann', [link('cid', 'Cid', '朋友'), link('bob', 'Bob', '師徒'), link('bob', 'Bob', '同門')], '', '主要')
    expect(keys.slice(1).map((k) => k.key)).toEqual(['同門:bob', '師徒:bob', '朋友:cid'])
  })
})

describe('valueItems', () => {
  const HERO = { id: 'e1', handle: 'hero', name: '林默' }
  const WORDS = { target: '對方名稱', shared: '共同別名', kind: '關係名稱' }

  it('numbers the names from one and ends with the relation under #, offering no shared alias beside them', () => {
    const items = valueItems(HERO, ALIAS, '', WORDS, '小默')
    expect(items.map((i) => [i.label, i.detail, i.text])).toEqual([
      ['師父', '1', '{{ann:師徒:hero:1}}'],
      ['徒弟', '2', '{{ann:師徒:hero:2}}'],
      ['師徒', '# 關係名稱', '{{ann:師徒:hero:#}}'],
    ])
    expect(items[2].ref).toEqual({ entryId: 'e1', relation: { id: 'r', part: 'kind' } })
    expect(items[1].ref).toEqual({ entryId: 'e1', aliasValueId: 'v2' })
  })

  it('offers what the source calls the holder when the relation has no names, or has them off', () => {
    for (const alias of [{ ...ALIAS, values: [], valueIds: [] }, { ...ALIAS, aliasesEnabled: false }]) {
      const items = valueItems(HERO, alias, '', WORDS)
      expect(items.map((i) => i.label)).toEqual(['林默', '師徒'])
      expect(items[0].ref).toEqual({ entryId: 'e1', relation: { id: 'r', part: 'target' } })
      expect(valueItems(HERO, alias, '', WORDS, '小默')[0]).toMatchObject({ label: '小默', detail: '共同別名', text: '{{ann:師徒:hero}}' })
    }
  })

  it('keeps the names whose number starts with the query, in either width, and the relation for #', () => {
    expect(valueItems(HERO, ALIAS, '2', WORDS).map((i) => i.key)).toEqual(['v2'])
    expect(valueItems(HERO, ALIAS, '２', WORDS).map((i) => i.key)).toEqual(['v2'])
    expect(valueItems(HERO, ALIAS, '#', WORDS).map((i) => i.key)).toEqual(['kind'])
    expect(valueItems(HERO, ALIAS, '＃', WORDS).map((i) => i.key)).toEqual(['kind'])
  })

  it('drops blank values but keeps the number of each remaining value', () => {
    const alias = { ...ALIAS, values: [{ id: 'v0', text: '  ', sort: 0 }, ...ALIAS.values] }
    expect(valueItems(HERO, alias, '', WORDS).slice(0, 2).map((i) => [i.key, i.detail])).toEqual([
      ['v1', '2'],
      ['v2', '3'],
    ])
  })

  it('returns nothing without a relation', () => {
    expect(valueItems(HERO, undefined, '', WORDS)).toEqual([])
  })
})

describe('linkByKey', () => {
  it('finds the relation by its key without case, whether its aliases are on or not', () => {
    const off = { ...ALIAS, aliasesEnabled: false }
    expect(linkByKey([ALIAS], '師徒:ANN')).toBe(ALIAS)
    expect(linkByKey([off], '師徒:ann')).toBe(off)
    expect(linkByKey([ALIAS], '朋友:ann')).toBeUndefined()
  })
})
