import { readdirSync, readFileSync } from 'node:fs'
import { beforeEach, expect, it, vi } from 'vitest'

const { call } = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('./ipc', () => ({ call }))

import * as timeline from './timeline'
import type { EventInput, Relation, RelationAlias } from './timeline'

const input: EventInput = {
  title: 'Battle',
  laneId: 'l1',
  start: { year: 1849, month: 3, day: null, hour: null },
  end: null,
  precision: 'month',
  locationEntryId: 'loc1',
  sceneId: null,
  description: 'desc',
  image: null,
  participants: ['p1'],
}

const cases: Array<[string, () => Promise<unknown>, unknown[]]> = [
  ['relations_for_entry', () => timeline.listRelationsForEntry('e1'), ['relations_for_entry', { entryId: 'e1' }]],
  ['relation_create', () => timeline.createRelation('a', 'b', '師徒'), ['relation_create', { sourceEntryId: 'a', targetEntryId: 'b', kind: '師徒', bidirectional: false }]],
  ['relation_create (bidirectional)', () => timeline.createRelation('a', 'b', '盟友', true), ['relation_create', { sourceEntryId: 'a', targetEntryId: 'b', kind: '盟友', bidirectional: true }]],
  ['relation_set_bidirectional', () => timeline.setRelationBidirectional('r1', true), ['relation_set_bidirectional', { id: 'r1', bidirectional: true }]],
  ['relation_update_kind', () => timeline.updateRelationKind('r1', 'rival'), ['relation_update_kind', { id: 'r1', kind: 'rival' }]],
  ['relation_set_aliases_enabled', () => timeline.setRelationAliasesEnabled('e1', 'r1', false), ['relation_set_aliases_enabled', { entryId: 'e1', relationId: 'r1', enabled: false }]],
  ['relation_delete', () => timeline.deleteRelation('r1'), ['relation_delete', { id: 'r1' }]],
  ['entry_relations_inherit', () => timeline.inheritEntryRelations('e1'), ['entry_relations_inherit', { entryId: 'e1' }]],
  ['entry_relations_restore', () => timeline.restoreEntryRelations('e1'), ['entry_relations_restore', { entryId: 'e1' }]],
  ['entry_relations_restore_preview', () => timeline.previewRestoreEntryRelations('e1'), ['entry_relations_restore_preview', { entryId: 'e1' }]],
  ['entry_relations_inherited', () => timeline.isEntryRelationsInherited('e1'), ['entry_relations_inherited', { entryId: 'e1' }]],
  ['relation_alias_add', () => timeline.addRelationAlias('r1', '師父'), ['relation_alias_add', { relationId: 'r1', text: '師父', side: 'source' }]],
  ['relation_alias_add (target side)', () => timeline.addRelationAlias('r1', '弟子', 'target'), ['relation_alias_add', { relationId: 'r1', text: '弟子', side: 'target' }]],
  ['relation_alias_rename', () => timeline.renameRelationAlias('a1', '恩師'), ['relation_alias_rename', { id: 'a1', text: '恩師' }]],
  ['relation_alias_delete', () => timeline.deleteRelationAlias('a1'), ['relation_alias_delete', { id: 'a1' }]],
  ['relation_aliases_list', () => timeline.listRelationAliases('r1'), ['relation_aliases_list', { relationId: 'r1' }]],
  ['relation_kinds_list', () => timeline.listRelationKinds(), ['relation_kinds_list']],
  ['relation_ends_for_entry', () => timeline.listRelationEnds('e1'), ['relation_ends_for_entry', { entryId: 'e1' }]],
  ['alias_options', () => timeline.listAliasOptions('e1'), ['alias_options', { entryId: 'e1' }]],
  ['event_create', () => timeline.createEvent(input), ['event_create', { input }]],
  ['event_update', () => timeline.updateEvent('ev1', input), ['event_update', { id: 'ev1', input }]],
  ['event_delete', () => timeline.deleteEvent('ev1'), ['event_delete', { id: 'ev1' }]],
  ['event_link_list', () => timeline.listEventLinks(), ['event_link_list']],
  ['event_link_create', () => timeline.createEventLink('e1', 'start', 'e2', 'end'), ['event_link_create', { aEntryId: 'e1', aSide: 'start', bEntryId: 'e2', bSide: 'end' }]],
  ['event_link_delete', () => timeline.deleteEventLink('ln1'), ['event_link_delete', { id: 'ln1' }]],
  ['event_get', () => timeline.getEvent('ev1'), ['event_get', { id: 'ev1' }]],
  ['events_list (lane)', () => timeline.listEvents('l1'), ['events_list', { laneId: 'l1' }]],
  ['events_list (all)', () => timeline.listEvents(null), ['events_list', { laneId: null }]],
  ['events_unscheduled', () => timeline.listUnscheduledEvents(), ['events_unscheduled']],
  ['lanes_list', () => timeline.listLanes(), ['lanes_list']],
  ['lane_create', () => timeline.createLane('P1', 'diamond', '#a1b2c3'), ['lane_create', { name: 'P1', shape: 'diamond', color: '#a1b2c3' }]],
  ['lane_update', () => timeline.updateLane('l1', 'P2', 'circle', null), ['lane_update', { id: 'l1', name: 'P2', shape: 'circle', color: null }]],
  ['lane_delete', () => timeline.deleteLane('l1'), ['lane_delete', { id: 'l1' }]],
  ['lanes_reorder', () => timeline.reorderLanes(['l2', 'l1']), ['lanes_reorder', { ids: ['l2', 'l1'] }]],
  [
    'event_overrides_apply',
    () => timeline.applyEventOverrides('g1', { title: 'Renamed', end: null }, ['start']),
    ['event_overrides_apply', { eventId: 'g1', set: { title: 'Renamed', end: null }, clear: ['start'] }],
  ],
]

beforeEach(() => {
  call.mockReset()
  call.mockResolvedValue(undefined)
})

it.each(cases)('%s calls call() with the exact command and arguments', async (_name, run, expected) => {
  await run()
  expect(call).toHaveBeenCalledTimes(1)
  expect(call.mock.calls[0]).toStrictEqual(expected)
})

it('returns the bidirectional relation and the alias side from Rust', async () => {
  const relation: Relation = { id: 'r1', sourceEntryId: 'a', targetEntryId: 'b', kind: '盟友', createdAt: 1, bidirectional: true, aliasesEnabled: true }
  const alias: RelationAlias = { id: 'al1', relationId: 'r1', text: '弟子', sort: 0, side: 'target' }
  call.mockResolvedValueOnce(relation)
  await expect(timeline.setRelationBidirectional('r1', true)).resolves.toEqual(relation)
  call.mockResolvedValueOnce(alias)
  await expect(timeline.addRelationAlias('r1', '弟子', 'target')).resolves.toEqual(alias)
})

const readRepo = (path: string) => readFileSync(`${process.cwd()}/${path}`, 'utf8')
const timelineSource = readRepo('src/api/timeline.ts')
const libSource = readRepo('src-tauri/src/lib.rs')

const relationsEventsDir = 'src-tauri/src/commands/relations_events'
const rustCommands = readdirSync(`${process.cwd()}/${relationsEventsDir}`).flatMap((file) =>
  [...readRepo(`${relationsEventsDir}/${file}`).matchAll(/#\[tauri::command(?:\([^)]*\))?\]\s*pub\s+(?:async\s+)?fn\s+(\w+)/g)].map((m) => m[1]),
)
const wrapperCommands = [...timelineSource.matchAll(/call<[^>]*>\(\s*'(\w+)'/g)].map((m) => m[1])

it('finds commands on both sides', () => {
  expect(rustCommands.length).toBeGreaterThan(0)
  expect(wrapperCommands.length).toBeGreaterThan(0)
})

it.each(rustCommands)('wraps Rust command %s', (name) => {
  expect(timelineSource).toContain(`'${name}'`)
})

it.each(wrapperCommands)('registers %s in lib.rs', (name) => {
  expect(libSource).toMatch(new RegExp(`commands::relations_events::${name}\\b`))
})
