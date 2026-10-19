import { createPinia, setActivePinia } from 'pinia'
import { ref } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { applyEventOverrides, updateEvent, type EffectiveEvent, type EventDate, type EventWrite, type Lane } from '@/api/timeline'
import { useToastStore } from '@/stores/toast'
import { useSpanSave, writeOverrides } from './useSpanSave'

vi.mock('@/api/timeline', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/timeline')>()),
  updateEvent: vi.fn(),
  applyEventOverrides: vi.fn(),
}))

const year = (y: number): EventDate => ({ year: y, month: null, day: null, hour: null })

const lanes: Lane[] = [
  { id: 'l1', name: '主線', sort: 0, shape: 'circle', color: null, origin: 'own', rulesetId: 'gregorian' },
  { id: 'l2', name: '林默', sort: 1, shape: 'circle', color: null, origin: 'own', rulesetId: 'gregorian' },
  { id: 'l3', name: '沙丘', sort: 2, shape: 'circle', color: null, origin: 'own', rulesetId: 'rs-dune' },
]

function evt(source: EffectiveEvent['source'], rulesetId: string | null = null): EffectiveEvent {
  return {
    event: { rulesetId,
      id: 'a',
      title: 'A',
      laneId: 'l1',
      start: year(5),
      end: null,
      precision: 'year',
      locationEntryId: null,
      sceneId: null,
      description: null,
      image: null,
      participants: [],
      createdAt: 0,
      updatedAt: 0,
    },
    source,
    overriddenFields: [],
  }
}

function setup(item: EffectiveEvent, onShift?: (write: EventWrite) => void) {
  const deps = {
    events: ref([item]),
    selectedId: ref<string | null>(null),
    dirty: ref(false),
    scale: ref<'year'>('year'),
    lanes: ref(lanes),
    reload: vi.fn(async () => {}),
    refreshSelected: vi.fn(),
    onShift,
  }
  return { deps, save: useSpanSave(deps) }
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.mocked(updateEvent).mockReset().mockResolvedValue(undefined as never)
  vi.mocked(applyEventOverrides).mockReset().mockResolvedValue(undefined as never)
})

describe('useSpanSave', () => {
  it('updates an own event in place, reloads and refreshes the selection', async () => {
    const { deps, save } = setup(evt('own'))
    const ok = await save.commitSpan('a', { start: year(6), end: null }, 'l2', 'year')

    expect(ok).toBe(true)
    expect(updateEvent).toHaveBeenCalledWith('a', expect.objectContaining({ laneId: 'l2', rulesetId: 'gregorian' }))
    expect(applyEventOverrides).not.toHaveBeenCalled()
    expect(deps.reload).toHaveBeenCalledOnce()
    expect(deps.refreshSelected).toHaveBeenCalledWith('a')
    expect(save.announcement.value).toContain('已更新')
  })

  it('passes an own write to onShift after the reload, before the selection refresh', async () => {
    const write = { ...evt('own').event, moved: ['b'], blocked: [] } as EventWrite
    vi.mocked(updateEvent).mockResolvedValueOnce(write)
    const order: string[] = []
    const onShift = vi.fn(() => order.push('shift'))
    const { deps, save } = setup(evt('own'), onShift)
    deps.reload.mockImplementation(async () => {
      order.push('reload')
    })
    deps.refreshSelected.mockImplementation(() => order.push('refresh'))
    await save.commitSpan('a', { start: year(6), end: null }, 'l1', 'year')

    expect(onShift).toHaveBeenCalledWith(write)
    expect(order).toEqual(['reload', 'shift', 'refresh'])
  })

  it('keeps the stored calendar of an own event on update', async () => {
    const { save } = setup(evt('own', 'rs-dune'))
    await save.commitSpan('a', { start: year(6), end: null }, 'l3', 'year')

    expect(updateEvent).toHaveBeenCalledWith('a', expect.objectContaining({ laneId: 'l3', rulesetId: 'rs-dune' }))
  })

  it('refuses a lane of another calendar with one message and no write', async () => {
    const { save } = setup(evt('own'))
    const ok = await save.commitSpan('a', { start: year(6), end: null }, 'l3', 'year')

    expect(ok).toBe(false)
    expect(updateEvent).not.toHaveBeenCalled()
    expect(applyEventOverrides).not.toHaveBeenCalled()
    expect(useToastStore().current?.text).toContain('事件的曆法必須與軌道相同')
  })

  it('sends Gregorian when the span has no lane', async () => {
    const { save } = setup(evt('own'))
    await save.commitSpan('a', { start: year(6), end: null }, null, 'year')

    expect(updateEvent).toHaveBeenCalledWith('a', expect.objectContaining({ laneId: null, rulesetId: 'gregorian' }))
  })

  it('writes an inherited event as overrides of the changed fields', async () => {
    const { save } = setup(evt('group'))
    await save.commitSpan('a', { start: year(6), end: null }, 'l2', 'year')

    expect(updateEvent).not.toHaveBeenCalled()
    expect(applyEventOverrides).toHaveBeenCalledWith('a', expect.objectContaining({ laneId: 'l2' }), [])
  })

  it('refuses a span while the open form has unsaved changes on the same event', async () => {
    const { deps, save } = setup(evt('own'))
    deps.selectedId.value = 'a'
    deps.dirty.value = true

    expect(await save.commitSpan('a', { start: year(6), end: null }, 'l1', 'year')).toBe(false)
    expect(updateEvent).not.toHaveBeenCalled()
  })

  it('refuses a span that is out of range without writing', async () => {
    const { save } = setup(evt('own'))
    expect(save.saveIssue(evt('own'), { start: year(100_000), end: null }, 'l1', 'year')).not.toBeNull()
    expect(await save.commitSpan('a', { start: year(100_000), end: null }, 'l1', 'year')).toBe(false)
    expect(updateEvent).not.toHaveBeenCalled()
  })

  it('rejects a second write on an event while the first is in flight', async () => {
    const { save } = setup(evt('own'))
    let finish = () => {}
    vi.mocked(updateEvent).mockReturnValueOnce(new Promise<void>((resolve) => (finish = resolve)) as never)

    const first = save.commitSpan('a', { start: year(6), end: null }, 'l1', 'year')
    expect(save.waitIfSaving('a')).toBe(true)
    expect(await save.commitSpan('a', { start: year(7), end: null }, 'l1', 'year')).toBe(false)

    finish()
    expect(await first).toBe(true)
    expect(save.waitIfSaving('a')).toBe(false)
  })

  it('writes nothing for an empty override plan', async () => {
    await writeOverrides({ kind: 'override', groupEventId: 'a', set: {}, clear: [] })
    expect(applyEventOverrides).not.toHaveBeenCalled()
  })
})
