import { describe, expect, it } from 'vitest'
import { buildSampleWorld } from './fixtures'
import { HANDLERS, UNSUPPORTED, type MockIpcError } from './handlers'
import { createInvoke } from './tauri'

const world = buildSampleWorld('project')
const invoke = createInvoke(HANDLERS, world, UNSUPPORTED)

async function rejectionOf(promise: Promise<unknown>): Promise<MockIpcError> {
  try {
    await promise
  } catch (error) {
    return error as MockIpcError
  }
  throw new Error('expected a rejection')
}

describe('mock invoke', () => {
  it('answers session_info with the sample project', async () => {
    expect(await invoke('session_info')).toMatchObject({ kind: 'project', name: '灰港之夜' })
  })

  it('rejects unknown commands with the command name', async () => {
    const error = await rejectionOf(invoke('no_such_command'))
    expect(error.code).toBe('invalid')
    expect(error.message).toContain('no_such_command')
  })

  it('refuses unsupported commands with the reason', async () => {
    const error = await rejectionOf(invoke('session_create_project'))
    expect(error.message).toContain(UNSUPPORTED.session_create_project!)
  })

  it('resolves plugin commands without a fixture', async () => {
    expect(await invoke('plugin:log|log', { level: 1, message: 'x' })).toBeUndefined()
    expect(await invoke('plugin:event|listen')).toBe(1)
  })

  it('updates an event of the sample world, scheduled or not', async () => {
    const input = { title: '改過', laneId: null, rulesetId: 'gregorian', start: null, end: null, precision: null }
    for (const id of ['ev-oath', 'ev-hire']) expect(await invoke('event_update', { id, input })).toMatchObject({ id, title: '改過' })
  })

  it('keeps saved graph positions, over the sample layout, until they are cleared', async () => {
    localStorage.removeItem('novelink.mock.graphPositions')
    const before = (await invoke('graph_positions_get')) as { entryId: string; x: number }[]
    const first = before[0]!
    await invoke('graph_positions_set', { positions: [{ entryId: first.entryId, x: first.x + 123, y: 7, pinned: false }] })
    const after = (await invoke('graph_positions_get')) as { entryId: string; x: number; y: number }[]
    expect(after).toHaveLength(before.length)
    expect(after.find((p) => p.entryId === first.entryId)).toMatchObject({ x: first.x + 123, y: 7 })
    await invoke('graph_positions_clear')
    expect(await invoke('graph_positions_get')).toEqual(before)
  })

  it('answers the entry by id and reports missing ids as notFound', async () => {
    expect(await invoke('entry_get', { id: 'e-linmo' })).toMatchObject({ name: '林默' })
    const error = await rejectionOf(invoke('entry_get', { id: 'e-missing' }))
    expect(error.code).toBe('notFound')
  })

  it('rolls up manuscript word counts from scenes to volumes', async () => {
    const scenes = world.manuscript.filter((node) => node.kind === 'scene')
    const total = scenes.reduce((sum, node) => sum + node.wordCount, 0)
    expect(await invoke('manuscript_book_word_count')).toEqual({
      words: total,
      all: scenes.reduce((sum, node) => sum + node.wordCountAll, 0),
    })
    const volume = await invoke('manuscript_word_count', { id: 'vol-1' })
    expect((volume as { words: number }).words).toBeGreaterThan(0)
  })

  it('resolves @handle mentions and reports unknown ones', async () => {
    expect(await invoke('mention_resolve', { text: '@linmo' })).toEqual({
      status: 'resolved',
      entryId: 'e-linmo',
      display: '林默',
      kind: { type: 'name' },
    })
    expect(await invoke('mention_resolve', { text: '{{linmo}}' })).toMatchObject({ status: 'resolved', entryId: 'e-linmo' })
    expect(await invoke('mention_resolve', { text: '@nobody' })).toEqual({
      status: 'unresolved',
      reason: { code: 'unknownHandle' },
    })
  })

  it('validates calendar parts through the real rules', async () => {
    const violations = await invoke('calendar_validate', { rulesetId: 'rs-harbor', parts: { month: 9 } })
    expect(violations).toEqual([{ part: 'month', code: 'out_of_range' }])
  })

  it('lists the scenes that mention an entry in reading order', async () => {
    const scenes = (await invoke('scenes_mentioning', { entryId: 'e-linmo' })) as string[]
    expect(scenes).toEqual(['sc-1-1', 'sc-3-2'])
  })

  it('merges graph settings patches over the defaults', async () => {
    const merged = (await invoke('graph_settings_set', { patch: { display: { arrows: false } } })) as {
      display: { arrows: boolean; edgeLabels: boolean }
    }
    expect(merged.display.arrows).toBe(false)
    expect(merged.display.edgeLabels).toBe(true)
  })

  it('keeps the alias switch in the merged filters', async () => {
    const merged = (await invoke('graph_settings_set', { patch: { filters: { showAliasOff: true } } })) as {
      filters: { showAliasOff: boolean; showOrphans: boolean }
    }
    expect(merged.filters.showAliasOff).toBe(true)
    expect(merged.filters.showOrphans).toBe(true)
  })

  it('merges group settings patches and keeps the other fields', async () => {
    const before = (await invoke('group_settings_get')) as { name: string; defaultEventScope: string }
    const merged = (await invoke('group_settings_set', { patch: { defaultEventScope: 'group' } })) as {
      name: string
      defaultEventScope: string
    }
    expect(merged.defaultEventScope).toBe('group')
    expect(merged.name).toBe(before.name)
  })

  it('answers the settings the stores read', async () => {
    expect(await invoke('setting_get', { key: 'handleSyncByDefault' })).toBe('true')
    expect(await invoke('setting_get', { key: 'missing' })).toBeNull()
  })

  it('resolves mention ids against the sample world', async () => {
    const holder = world.derivedAliases['e-linmo']![0]!.valueIds[0]!
    const refs = [
      { entryId: 'e-linmo' },
      { entryId: 'e-linmo', aliasValueId: holder },
      { entryId: 'e-linmo', aliasValueId: 'ra-missing' },
      { entryId: 'e-nobody' },
    ]
    const rows = (await invoke('mention_resolve_ids', { refs })) as { status: string; displayText: string | null }[]
    expect(rows.map((row) => row.status)).toEqual(['ok', 'ok', 'aliasMissing', 'entryMissing'])
    expect(rows[0]!.displayText).toBe('林默')
    expect(rows[1]!.displayText).toBe('商會信差')
  })

  it('rejects an event without a calendar, as the backend does', async () => {
    await expect(
      invoke('event_create', { input: { title: '無曆法', laneId: null, start: null, end: null, precision: null } }),
    ).rejects.toMatchObject({ code: 'invalid', message: 'event calendar is required 事件需要曆法' })
  })

  it('fills empty event date parts the way the backend does', async () => {
    const created = (await invoke('event_create', {
      input: {
        title: '建立',
        laneId: null,
        rulesetId: 'gregorian',
        start: { year: 417, month: null, day: null, hour: null },
        end: null,
        precision: 'year',
        locationEntryId: null,
        sceneId: null,
        description: null,
        image: null,
        participants: [],
      },
    })) as { start: unknown; end: unknown; precision: string }
    expect(created.start).toEqual({ year: 417, month: 1, day: 1, hour: 0 })
    expect(created.end).toEqual(created.start)
    expect(created.precision).toBe('year')
  })

  it('returns mention literals unchanged', async () => {
    expect(await invoke('mention_convert_literals', { texts: ['@linmo', 'plain'] })).toEqual(['@linmo', 'plain'])
  })
})

describe('mock event links', () => {
  it('keeps links between own events and removes them on delete', async () => {
    const [a, b] = world.eventEntries.filter((e) => e.source === 'own')
    // The sample world starts with a short chain of links.
    const seeded = (await invoke('event_link_list')) as unknown[]
    expect(seeded.length).toBeGreaterThan(0)
    const link = (await invoke('event_link_create', { aEntryId: a.id, aSide: 'end', bEntryId: b.id, bSide: 'start' })) as { id: string }
    expect(await invoke('event_link_list')).toEqual([...seeded, { id: link.id, aEntryId: a.id, aSide: 'end', bEntryId: b.id, bSide: 'start' }])
    await invoke('event_link_delete', { id: link.id })
    expect(await invoke('event_link_list')).toEqual(seeded)
  })

  it('refuses a link to a group event, as the backend does', async () => {
    const [own] = world.eventEntries.filter((e) => e.source === 'own')
    const group = world.eventEntries.find((e) => e.source !== 'own')!
    const error = await rejectionOf(invoke('event_link_create', { aEntryId: own.id, aSide: 'start', bEntryId: group.id, bSide: 'start' }))
    expect(error.code).toBe('invalid')
  })
})

describe('mock snapshots', () => {
  it('keeps snapshots in memory per world: create, list newest first, restore adds one', async () => {
    const own = buildSampleWorld('project')
    const call = createInvoke(HANDLERS, own, UNSUPPORTED)
    const id = await call('snapshot_create', { sceneId: 'sc-1-1' })
    expect(await call('snapshot_list', { sceneId: 'sc-1-1' })).toMatchObject([{ id, manual: true, merged: false }])
    await call('snapshot_restore', { id })
    expect(await call('snapshot_list', { sceneId: 'sc-1-1' })).toHaveLength(2)
    expect(await call('snapshot_list', { sceneId: 'sc-3-1' })).toEqual([])
  })
})

describe('mock event entries', () => {
  it('lists the time as the event type\'s one system slot, then ordinary relation fields', async () => {
    const own = buildSampleWorld('project')
    const call = createInvoke(HANDLERS, own, UNSUPPORTED)
    const slots = (await call('slots_list', { typeId: 't-event' })) as { name: string; systemKey: string | null; system: boolean }[]
    expect(slots.map((s) => [s.name, s.systemKey, s.system])).toEqual([
      ['時間', 'when', true],
      ['參與者', null, false],
      ['地點', null, false],
      ['簡介', null, false],
    ])
  })

  it('reads an event entry\'s values from the event, so the entry page shows its time', async () => {
    const own = buildSampleWorld('project')
    const call = createInvoke(HANDLERS, own, UNSUPPORTED)
    const event = own.eventEntries.find((e) => e.when.start !== null && e.participants.length > 0)!
    const values = (await call('entry_values', { entryId: event.id })) as { slotId: string; valueJson: string }[]
    const byId = Object.fromEntries(values.map((v) => [v.slotId, JSON.parse(v.valueJson)]))
    expect(byId['s-ev-when']).toEqual(event.when)
    expect(byId['s-ev-people']).toEqual(event.participants)
  })
})
