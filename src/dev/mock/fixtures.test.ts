import { describe, expect, it } from 'vitest'
import { buildSampleWorld, sceneOrder } from './fixtures'
import { validateDatetime } from '@/db/calendar'
import { parseOptions } from '@/db/slots'

const world = buildSampleWorld('project')

function ids<T extends { id: string }>(rows: T[]): string[] {
  return rows.map((row) => row.id)
}

describe('sample world', () => {
  it('names the project and its group the way the design does', () => {
    expect(world.session).toMatchObject({ kind: 'project', name: '灰港之夜', groupId: 'grp-harbor' })
    expect(buildSampleWorld('group').session).toMatchObject({ kind: 'group', name: '灰港宇宙' })
  })

  it('has five entry types with the design shapes', () => {
    expect(world.types.map((t) => [t.entryType.name, t.entryType.shape])).toEqual([
      ['角色', 'circle'],
      ['地點', 'diamond'],
      ['物品', 'triangle'],
      ['勢力', 'hexagon'],
      ['事件', 'rounded-square'],
    ])
  })

  it('includes the named entries of the sample', () => {
    const names = world.entries.map((entry) => entry.name)
    for (const name of ['林默', '灰港', '灰港商會', '潮汐石', '沈舟']) expect(names).toContain(name)
  })

  it('gives every entry a unique handle and an entry type that exists', () => {
    const handles = world.entries.map((entry) => entry.handle)
    expect(new Set(handles).size).toBe(handles.length)
    const typeIds = new Set(world.types.map((t) => t.entryType.id))
    for (const entry of world.entries) expect(typeIds.has(entry.typeId)).toBe(true)
  })

  it('points every relation at entries that exist', () => {
    const entryIds = new Set(ids(world.entries))
    for (const relation of world.relations) {
      expect(entryIds.has(relation.sourceEntryId), relation.id).toBe(true)
      expect(entryIds.has(relation.targetEntryId), relation.id).toBe(true)
    }
  })

  it('attaches relation aliases to relations that exist', () => {
    const relationIds = new Set(ids(world.relations))
    for (const alias of world.relationAliases) expect(relationIds.has(alias.relationId)).toBe(true)
  })

  it('gives 角色 slots of every kind the design shows', () => {
    const kinds = new Set(world.slotsByType['t-char']!.map((slot) => slot.kind))
    for (const kind of ['TEXT', 'NUMBER', 'SELECT', 'RELATION', 'MULTI_SELECT', 'TAGS', 'LONG_TEXT', 'LIST', 'TABLE', 'IMAGE']) {
      expect(kinds.has(kind as never), kind).toBe(true)
    }
  })

  it('stores option and value JSON that the db layer parses', () => {
    for (const slot of world.slotsByType['t-char']!) {
      expect(() => parseOptions(slot.kind, slot.optionsJson)).not.toThrow()
    }
    for (const [entryId, values] of Object.entries(world.valuesByEntry)) {
      for (const value of values) expect(() => JSON.parse(value.valueJson), entryId).not.toThrow()
    }
  })

  it('has a 2-volume manuscript whose scenes are all reachable', () => {
    const volumes = world.manuscript.filter((node) => node.kind === 'volume')
    expect(volumes).toHaveLength(2)
    const scenes = world.manuscript.filter((node) => node.kind === 'scene').map((node) => node.id)
    expect(sceneOrder(world.manuscript).sort()).toEqual(scenes.sort())
  })

  it('counts words in the scene text it stores', () => {
    const scene = world.manuscript.find((node) => node.id === 'sc-3-2')!
    expect(scene.wordCount).toBeGreaterThan(0)
    expect(scene.wordCountAll).toBeGreaterThan(scene.wordCount)
  })

  it('finds the sample mentions in scene text', () => {
    const rows = world.mentionsByScene['sc-3-2']!
    const names = rows.map((row) => world.entries.find((entry) => entry.id === row.entryId)?.name)
    expect(names).toEqual(expect.arrayContaining(['林默', '灰港商會', '潮汐石', '沈舟']))
  })

  it('keeps 灰港 apart from 灰港商會 in the mention scan', () => {
    const harborRows = world.mentionsByScene['sc-3-2']!.filter((row) => row.entryId === 'e-harbor')
    expect(harborRows).toEqual([])
  })

  it('checks each event lane exists', () => {
    const laneIds = new Set(ids(world.lanes))
    for (const event of world.events) {
      if (event.event.laneId !== null) expect(laneIds.has(event.event.laneId)).toBe(true)
    }
  })

  it('validates calendar dates with the real rules', () => {
    const harbor = world.rulesets.find((ruleset) => ruleset.id === 'rs-harbor')!
    expect(validateDatetime(harbor, { month: 13 }).length).toBeGreaterThan(0)
    expect(validateDatetime(harbor, { month: 1, day: 31 })).toEqual([{ part: 'day', code: 'out_of_range' }])
  })

  it('has a registry with one project and one group missing from disk', () => {
    expect(world.projects.some((project) => project.missing)).toBe(true)
    expect(world.groups.some((group) => group.missing)).toBe(true)
  })

  it('empties the content but keeps the session and registry for the empty variant', () => {
    const empty = buildSampleWorld('project', 'empty')
    expect(empty.types).toEqual([])
    expect(empty.entries).toEqual([])
    expect(empty.manuscript).toEqual([])
    expect(empty.projects.length).toBe(world.projects.length)
  })

  it('makes group entries read as own inside the group window', () => {
    const group = buildSampleWorld('group')
    expect(group.entries.every((entry) => entry.source === 'own')).toBe(true)
    expect(group.types.every((type) => type.source === 'own')).toBe(true)
  })
})
