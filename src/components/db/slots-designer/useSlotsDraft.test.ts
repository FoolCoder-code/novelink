import { describe, expect, it } from 'vitest'
import type { Slot } from '@/api/world'
import { defaultOptions, serializeOptions } from '@/db/slots'
import { isFixedRow, useSlotsDraft } from './useSlotsDraft'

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
    systemKey: null,
    system: false,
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

describe('useSlotsDraft on a group type seen from a project', () => {
  const groupSlots = [slot('g1', '身分', { origin: 'group', sort: 0 }), slot('g2', '出生地', { origin: 'group', sort: 1 })]
  const projectSlots = [slot('p1', '外號', { origin: 'project', sort: 0 }), slot('p2', '座右銘', { origin: 'project', sort: 1 })]
  const mixed = [...groupSlots, ...projectSlots]

  it('tags rows with their origin and treats a missing origin as own', () => {
    const draft = useSlotsDraft(mixed)
    expect(draft.rows.value.map((r) => r.origin)).toEqual(['group', 'group', 'project', 'project'])
    expect(useSlotsDraft(base).rows.value[0].origin).toBe('own')
  })

  it('ignores edits, moves and removes of group rows', () => {
    const draft = useSlotsDraft(mixed)
    draft.update('g1', { name: '改名' })
    draft.move('g1', 1)
    draft.remove('g2')
    expect(draft.rows.value.map((r) => r.key)).toEqual(['g1', 'g2', 'p1', 'p2'])
    expect(draft.rows.value[0].name).toBe('身分')
    expect(draft.dirty.value).toBe(false)
  })

  it('moves project rows only among themselves and keeps group rows in place', () => {
    const draft = useSlotsDraft(mixed)
    draft.move('p2', -1)
    expect(draft.rows.value.map((r) => r.key)).toEqual(['g1', 'g2', 'p2', 'p1'])
    draft.move('p2', -9)
    expect(draft.rows.value.map((r) => r.key)).toEqual(['g1', 'g2', 'p2', 'p1'])
    draft.move('p1', 9)
    expect(draft.rows.value.map((r) => r.key)).toEqual(['g1', 'g2', 'p2', 'p1'])
  })

  it('adds a project row after the project rows when asked for one', () => {
    const draft = useSlotsDraft(mixed)
    const key = draft.add('TEXT', 'project')
    expect(draft.rows.value.at(-1)).toMatchObject({ key, id: null, origin: 'project' })
    expect(draft.rows.value.map((r) => r.origin)).toEqual(['group', 'group', 'project', 'project', 'project'])
  })

  it('adds an own row by default', () => {
    const draft = useSlotsDraft(base)
    draft.add()
    expect(draft.rows.value.at(-1)?.origin).toBe('own')
  })

  it('plans nothing when only group rows are present and nothing changed', () => {
    const draft = useSlotsDraft(mixed)
    expect(draft.projectPlan()).toEqual({ creates: [], updates: [], deletes: [], overrides: [], order: ['p1', 'p2'], savedOrder: ['p1', 'p2'] })
  })

  it('plans a create, an update and a delete of project rows', () => {
    const draft = useSlotsDraft(mixed)
    draft.update('p1', { name: ' 綽號 ', required: true })
    draft.remove('p2')
    const key = draft.add('NUMBER', 'project')
    draft.update(key, { name: '幸運數' })
    const plan = draft.projectPlan()
    expect(plan.creates).toEqual([
      { key, name: '幸運數', kind: 'NUMBER', required: false, showInList: false, optionsJson: serializeOptions('NUMBER', defaultOptions('NUMBER')) },
    ])
    expect(plan.updates).toEqual([{ id: 'p1', name: '綽號', required: true, showInList: false, optionsJson: null }])
    expect(plan.deletes).toEqual(['p2'])
    expect(plan.order).toEqual(['p1', key])
    expect(plan.savedOrder).toEqual(['p1', 'p2'])
  })

  it('plans no update for a group row or for an unchanged project row', () => {
    const draft = useSlotsDraft(mixed)
    draft.update('p1', { name: '外號' })
    expect(draft.projectPlan().updates).toEqual([])
  })

  it('puts a moved new row into the planned order', () => {
    const draft = useSlotsDraft(mixed)
    const key = draft.add('TEXT', 'project')
    draft.move(key, -2)
    expect(draft.projectPlan().order).toEqual([key, 'p1', 'p2'])
  })

  it('reports duplicate names across group and project rows', () => {
    const draft = useSlotsDraft(mixed)
    draft.update('p1', { name: '身分' })
    expect(draft.errors()).toEqual({ p1: '欄位名稱重複 Field name already in use' })
  })

  it('overrides a group row in place and keeps its values for editing', () => {
    const draft = useSlotsDraft(mixed)
    draft.override('g1')
    expect(draft.rows.value[0]).toMatchObject({ key: 'g1', id: 'g1', name: '身分', origin: 'overridden' })
    expect(draft.dirty.value).toBe(true)
    draft.update('g1', { name: '出身', required: true })
    expect(draft.rows.value[0]).toMatchObject({ name: '出身', required: true, origin: 'overridden' })
  })

  it('ignores an override of a row that is not a group row', () => {
    const draft = useSlotsDraft(mixed)
    draft.override('p1')
    draft.override('missing')
    expect(draft.rows.value.map((r) => r.origin)).toEqual(['group', 'group', 'project', 'project'])
    expect(draft.dirty.value).toBe(false)
  })

  it('keeps an overridden row in the group order and never removes it', () => {
    const draft = useSlotsDraft(mixed)
    draft.override('g1')
    draft.move('p2', -1)
    expect(draft.rows.value.map((r) => r.key)).toEqual(['g1', 'g2', 'p2', 'p1'])
    draft.remove('g1')
    expect(draft.rows.value[0].key).toBe('g1')
  })

  it('plans an override with the edited values of a newly overridden row', () => {
    const draft = useSlotsDraft(mixed)
    draft.override('g1')
    draft.update('g1', { name: ' 出身 ', required: true })
    expect(draft.projectPlan().overrides).toEqual([
      expect.objectContaining({ groupSlotId: 'g1', name: '出身', required: true }),
    ])
    expect(draft.projectPlan().updates).toEqual([])
  })

  it('plans no override for a saved override that is unchanged, and plans it once edited', () => {
    const overridden = [slot('g1', '身分', { origin: 'overridden', required: true }), ...projectSlots]
    const draft = useSlotsDraft(overridden)
    expect(draft.projectPlan().overrides).toEqual([])
    draft.update('g1', { name: '出身' })
    expect(draft.projectPlan().overrides).toEqual([expect.objectContaining({ groupSlotId: 'g1', name: '出身' })])
  })
})

describe('useSlotsDraft on system fields', () => {
  const when = slot('w', '時間', { system: true, systemKey: 'when', kind: 'DATE_RANGE' })
  const participants = slot('pa', '參與者', {
    system: true,
    systemKey: 'participants',
    kind: 'RELATION',
    optionsJson: '{"targetTypeId":"t1","multiple":true}',
    sort: 1,
  })
  const place = slot('pl', '地點', { system: true, systemKey: 'place', kind: 'RELATION', optionsJson: '{"targetTypeId":"t2","multiple":false}', sort: 2 })

  it('carries the system flag and key onto the rows', () => {
    const rows = useSlotsDraft([when, participants]).rows.value
    expect(rows.map((r) => [r.system, r.systemKey])).toEqual([
      [true, 'when'],
      [true, 'participants'],
    ])
    expect(useSlotsDraft(base).rows.value[0]).toMatchObject({ system: false, systemKey: null })
  })

  it('never removes a system row', () => {
    const draft = useSlotsDraft([when])
    draft.remove('w')
    expect(draft.rows.value.map((r) => r.key)).toEqual(['w'])
    expect(draft.dirty.value).toBe(false)
  })

  it('keeps the time row fixed and still renames and moves the other system rows', () => {
    const place = slot('pl', '地點', { system: true, systemKey: 'place', kind: 'RELATION' })
    const draft = useSlotsDraft([when, participants, place])
    draft.update('w', { name: '何時' })
    draft.update('pa', { name: '同行' })
    draft.move('pa', 1)
    expect(draft.rows.value.map((r) => [r.key, r.name])).toEqual([
      ['w', '時間'],
      ['pl', '地點'],
      ['pa', '同行'],
    ])
  })

  it('keeps the target type and count of participants when their options change', () => {
    const draft = useSlotsDraft([participants])
    draft.update('pa', { options: { targetTypeId: 't2', multiple: false } })
    expect(draft.rows.value[0].options).toEqual({ targetTypeId: 't1', multiple: true })
    expect(draft.dirty.value).toBe(false)
  })

  it('keeps only the target type of place when its options change', () => {
    const draft = useSlotsDraft([place])
    draft.update('pl', { options: { targetTypeId: 't3', multiple: true } })
    expect(draft.rows.value[0].options).toEqual({ targetTypeId: 't2', multiple: true })
  })

  it('reports a name that collides with a system field of the group, on the editable row only', () => {
    const groupWhen = slot('gw', '時間', { origin: 'group', system: true, systemKey: 'when', kind: 'DATE_RANGE' })
    const draft = useSlotsDraft([groupWhen, slot('p1', '外號', { origin: 'project', sort: 1 })])
    draft.update('p1', { name: '時間' })
    expect(draft.errors()).toEqual({ p1: '欄位名稱重複 Field name already in use' })
  })
})

describe('useSlotsDraft time slot', () => {
  const time = slot('w', '時間', { kind: 'DATE_RANGE', system: true, systemKey: 'when' })
  const keys = (draft: ReturnType<typeof useSlotsDraft>) => draft.rows.value.map((r) => r.key)

  it('stays first: moves in either direction leave it in place', () => {
    const draft = useSlotsDraft([time, slot('p', '參與者'), slot('q', '地點')])
    draft.move('w', 1)
    draft.move('p', -1)
    expect(keys(draft)).toEqual(['w', 'p', 'q'])
    draft.move('q', -1)
    expect(keys(draft)).toEqual(['w', 'q', 'p'])
  })

  it('ignores updates and removal of the time slot', () => {
    const draft = useSlotsDraft([time, slot('p', '參與者')])
    draft.update('w', { name: '何時', required: true, showInList: true })
    draft.remove('w')
    expect(draft.rows.value[0]).toMatchObject({ key: 'w', name: '時間', required: false, showInList: false })
    expect(draft.dirty.value).toBe(false)
  })

  it('cannot be overridden even when the group owns it', () => {
    const draft = useSlotsDraft([slot('w', '時間', { kind: 'DATE_RANGE', system: true, systemKey: 'when', origin: 'group' })])
    draft.override('w')
    expect(draft.rows.value[0].origin).toBe('group')
  })

  it('is a fixed row', () => {
    const draft = useSlotsDraft([time])
    expect(isFixedRow(draft.rows.value[0])).toBe(true)
  })
})
