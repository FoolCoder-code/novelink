import { describe, expect, it } from 'vitest'
import type { Appearance } from '@/api/manuscript'
import type { EffectiveType } from '@/api/world'
import { CLOSE, OPEN } from '@/db/mentionToken'
import { firstLine, groupAppearances, mostMentioned, plainText, sortRows } from './asideModel'

const types: EffectiveType[] = [
  { entryType: { id: 't-char', name: '角色', color: 'ember', shape: 'circle', sort: 0, systemKey: null, undeletable: false }, source: 'own' },
  { entryType: { id: 't-place', name: '地點', color: 'jade', shape: 'diamond', sort: 1, systemKey: null, undeletable: false }, source: 'own' },
]

const rows: Appearance[] = [
  { entryId: 'e1', count: 1, name: '沈舟', typeId: 't-char' },
  { entryId: 'e2', count: 6, name: '林默', typeId: 't-char' },
  { entryId: 'e3', count: 1, name: '灰港', typeId: 't-place' },
  { entryId: 'e4', count: 2, name: '無類型', typeId: null },
]

describe('plainText', () => {
  it('keeps text runs and drops mention tokens', () => {
    const stored = `走進${OPEN}e:abc${CLOSE}的房間`
    expect(plainText(stored)).toBe('走進的房間')
  })

  it('drops stray markers that do not start a valid token', () => {
    expect(plainText(`甲${OPEN}乙${CLOSE}`)).toBe('甲乙')
  })
})

describe('firstLine', () => {
  it('returns the first non-blank trimmed line', () => {
    expect(firstLine('\n  \n  外來的信差  \n第二行')).toBe('外來的信差')
  })

  it('returns an empty string for blank text', () => {
    expect(firstLine('  \n ')).toBe('')
  })
})

describe('sortRows', () => {
  it('sorts by count descending and breaks ties by name', () => {
    const tied: Appearance[] = [
      { entryId: 'a', count: 2, name: 'Zeta', typeId: 't' },
      { entryId: 'b', count: 2, name: 'Alpha', typeId: 't' },
    ]
    expect(sortRows(tied, 'count-desc').map((r) => r.entryId)).toEqual(['b', 'a'])
  })

  it('sorts by count ascending', () => {
    expect(sortRows(rows, 'count-asc').map((r) => r.count)).toEqual([1, 1, 2, 6])
  })

  it('does not mutate its input', () => {
    const copy = [...rows]
    sortRows(rows, 'count-desc')
    expect(rows).toEqual(copy)
  })
})

describe('mostMentioned', () => {
  it('returns the entry with the highest count', () => {
    expect(mostMentioned(rows)?.entryId).toBe('e2')
  })

  it('returns null for no rows', () => {
    expect(mostMentioned([])).toBeNull()
  })
})

describe('groupAppearances', () => {
  const uncategorized = '未分類'

  it('groups by type in the type list order with a count-sorted body', () => {
    const groups = groupAppearances(rows, types, { typeId: null, sort: 'count-desc', uncategorized })
    expect(groups.map((g) => [g.typeName, g.rows.length])).toEqual([
      ['角色', 2],
      ['地點', 1],
      ['未分類', 1],
    ])
    expect(groups[0].rows.map((r) => r.entryId)).toEqual(['e2', 'e1'])
    expect(groups[0].shape).toBe('circle')
    expect(groups[1].color).toBe('jade')
  })

  it('filters to one type and drops the uncategorized group', () => {
    const groups = groupAppearances(rows, types, { typeId: 't-place', sort: 'count-desc', uncategorized })
    expect(groups.map((g) => g.typeName)).toEqual(['地點'])
  })

  it('returns no groups for no rows', () => {
    expect(groupAppearances([], types, { typeId: null, sort: 'count-desc', uncategorized })).toEqual([])
  })
})
