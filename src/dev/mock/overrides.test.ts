import { beforeEach, describe, expect, it } from 'vitest'
import { buildSampleWorld } from './fixtures'
import { HANDLERS, UNSUPPORTED, type MockIpcError } from './handlers'
import { createInvoke } from './tauri'

// ev-warehouse is a group event the project overrides on start, end and precision.
const SEEDED_EVENT = 'ev-warehouse'
const GROUP_EVENT = 'ev-tariff'

async function rejectionOf(promise: Promise<unknown>): Promise<MockIpcError> {
  try {
    await promise
  } catch (error) {
    return error as MockIpcError
  }
  throw new Error('expected a rejection')
}

type Event = { id: string; title: string; start: { year: number; hour: number | null } | null; precision: string | null }
type Effective = { event: Event; source: string; overriddenFields: string[] }

describe('mock event overrides', () => {
  let invoke: ReturnType<typeof createInvoke>

  beforeEach(() => {
    invoke = createInvoke(HANDLERS, buildSampleWorld('project'), UNSUPPORTED)
  })

  it('reads the seeded override as overridden with its start and precision', async () => {
    const effective = (await invoke('event_get', { id: SEEDED_EVENT })) as Effective
    expect(effective.source).toBe('overridden')
    expect(effective.overriddenFields).toEqual(['start', 'end', 'precision'])
    expect(effective.event.start).toMatchObject({ year: 417, hour: 23 })
    expect(effective.event.precision).toBe('hour')
  })

  it('sets a title on a group event and reads it back in the lane list', async () => {
    await invoke('event_overrides_apply', { eventId: GROUP_EVENT, set: { title: '稅則' }, clear: [] })
    const lane = (await invoke('events_list', { laneId: 'ln-main' })) as Effective[]
    const found = lane.find((effective) => effective.event.id === GROUP_EVENT)
    expect(found).toMatchObject({ source: 'overridden', overriddenFields: ['title'], event: { title: '稅則' } })
    expect(await invoke('event_overrides_list', { groupEventId: GROUP_EVENT })).toEqual(['title'])
  })

  it('clears the seeded date override together and restores the group values', async () => {
    await invoke('event_overrides_apply', {
      eventId: SEEDED_EVENT,
      set: {},
      clear: ['start', 'end', 'precision'],
    })
    const effective = (await invoke('event_get', { id: SEEDED_EVENT })) as Effective
    expect(effective.source).toBe('group')
    expect(effective.overriddenFields).toEqual([])
    expect(effective.event.start).toMatchObject({ year: 417, month: 3, day: 14, hour: null })
    expect(effective.event.precision).toBe('day')
  })

  it('sets all three date fields together on a group event', async () => {
    const start = { year: 418, month: 1, day: 2, hour: null }
    await invoke('event_overrides_apply', {
      eventId: GROUP_EVENT,
      set: { start, end: null, precision: 'day' },
      clear: [],
    })
    const effective = (await invoke('event_get', { id: GROUP_EVENT })) as Effective
    expect(effective.event.start).toEqual(start)
    expect(effective.overriddenFields).toEqual(['start', 'end', 'precision'])
  })

  it('refuses to override one of start, end and precision alone', async () => {
    const error = await rejectionOf(
      invoke('event_overrides_apply', { eventId: GROUP_EVENT, set: { start: { year: 418, month: 1, day: 2, hour: null } }, clear: [] }),
    )
    expect(error).toEqual({ code: 'invalid', message: 'start, end and precision are overridden together' })
  })

  it('refuses to clear one date field while the others stay overridden', async () => {
    const error = await rejectionOf(invoke('event_overrides_apply', { eventId: SEEDED_EVENT, set: {}, clear: ['start'] }))
    expect(error.code).toBe('invalid')
  })

  it('refuses an unknown field and a field both set and cleared', async () => {
    const unknown = await rejectionOf(invoke('event_overrides_apply', { eventId: GROUP_EVENT, set: { colour: 'red' }, clear: [] }))
    expect(unknown).toEqual({ code: 'invalid', message: 'unknown event field colour' })
    const both = await rejectionOf(invoke('event_overrides_apply', { eventId: GROUP_EVENT, set: { title: 'a' }, clear: ['title'] }))
    expect(both.code).toBe('invalid')
  })

  it('refuses an own event and an unknown event as notFound', async () => {
    const own = await rejectionOf(invoke('event_overrides_apply', { eventId: 'ev-lamp', set: { title: 'x' }, clear: [] }))
    expect(own.code).toBe('notFound')
    const missing = await rejectionOf(invoke('event_overrides_apply', { eventId: 'ev-none', set: { title: 'x' }, clear: [] }))
    expect(missing.code).toBe('notFound')
  })

  it('refuses overrides in a group session, where every event is its own', async () => {
    const group = createInvoke(HANDLERS, buildSampleWorld('group'), UNSUPPORTED)
    const error = await rejectionOf(group('event_overrides_apply', { eventId: GROUP_EVENT, set: { title: 'x' }, clear: [] }))
    expect(error.code).toBe('notFound')
  })
})

describe('mock entry name overrides', () => {
  let invoke: ReturnType<typeof createInvoke>

  beforeEach(() => {
    invoke = createInvoke(HANDLERS, buildSampleWorld('project'), UNSUPPORTED)
  })

  it('sets a name that entry_get and the summary both read back', async () => {
    const result = (await invoke('entry_name_override_set', { entryId: 'e-hgs', name: '  商會  ' })) as { name: string; source: string }
    expect(result).toMatchObject({ name: '商會', source: 'overridden' })
    expect(await invoke('entry_get', { id: 'e-hgs' })).toMatchObject({ name: '商會', source: 'overridden' })
    const rows = (await invoke('entries_summary', { typeId: null })) as { id: string; name: string; source: string }[]
    expect(rows.find((row) => row.id === 'e-hgs')).toMatchObject({ name: '商會', source: 'overridden' })
  })

  it('clears a name override and reads the group name again', async () => {
    await invoke('entry_name_override_set', { entryId: 'e-hgs', name: '商會' })
    const cleared = (await invoke('entry_name_override_clear', { entryId: 'e-hgs' })) as { name: string; source: string }
    expect(cleared).toMatchObject({ name: '灰港商會', source: 'group' })
    expect(await invoke('entry_get', { id: 'e-hgs' })).toMatchObject({ name: '灰港商會', source: 'group' })
  })

  it('refuses an empty name and an unknown entry', async () => {
    const empty = await rejectionOf(invoke('entry_name_override_set', { entryId: 'e-hgs', name: '   ' }))
    expect(empty.code).toBe('invalid')
    const missing = await rejectionOf(invoke('entry_name_override_set', { entryId: 'e-none', name: '甲' }))
    expect(missing.code).toBe('notFound')
  })
})
