import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { h } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import {
  createEvent,
  listEvents,
  listLanes,
  revertEventOverride,
  setEventOverride,
  updateEvent,
  type EffectiveEvent,
  type Event,
} from '@/api/timeline'
import { getManuscriptTree } from '@/api/manuscript'
import { listEntries } from '@/api/world'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import TimelineView from './TimelineView.vue'

vi.mock('@/api/timeline')
vi.mock('@/api/manuscript')
vi.mock('@/api/world')

function ev(
  id: string,
  title: string,
  start: Event['start'],
  laneId: string | null,
  source: EffectiveEvent['source'] = 'own',
  overridden: string[] = [],
  end: Event['end'] = null,
): EffectiveEvent {
  const event: Event = {
    id,
    title,
    laneId,
    start,
    end,
    precision: start ? 'day' : null,
    locationEntryId: null,
    sceneId: null,
    description: null,
    image: null,
    participants: [],
    createdAt: 0,
    updatedAt: 0,
  }
  return { event, source, overriddenFields: overridden as EffectiveEvent['overriddenFields'] }
}

const day = (year: number, month: number | null, dayOfMonth: number | null = null) => ({
  year,
  month,
  day: dayOfMonth,
  hour: null,
})

let events: EffectiveEvent[]

async function mountView(kind: 'project' | 'group' = 'project') {
  const pinia = createPinia()
  setActivePinia(pinia)
  const toast = useToastStore()
  const pushError = vi.spyOn(toast, 'pushError')
  const push = vi.spyOn(toast, 'push')
  useSessionStore().info = { kind, path: '/p', id: 'p1', name: 'N', groupStatus: null, groupId: null, groupFolder: null }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/timeline', component: TimelineView },
      { path: '/group/timeline', component: TimelineView },
    ],
  })
  await router.push(kind === 'group' ? '/group/timeline' : '/timeline')
  await router.isReady()
  const wrapper = mount({ render: () => h(RouterView) }, { global: { plugins: [pinia, router] }, attachTo: document.body })
  await flushPromises()
  return { wrapper, pushError, push }
}

beforeEach(() => {
  vi.mocked(listLanes).mockResolvedValue([
    { id: 'l1', name: '主線', sort: 0, origin: 'own' },
    { id: 'l2', name: '林默', sort: 1, origin: 'own' },
  ])
  events = []
  vi.mocked(listEvents).mockImplementation(async () => events)
  vi.mocked(listEntries).mockResolvedValue([])
  vi.mocked(getManuscriptTree).mockResolvedValue([])
  vi.mocked(createEvent).mockResolvedValue(ev('new', 'x', null, null).event)
  vi.mocked(updateEvent).mockResolvedValue(ev('u', 'x', null, null).event)
  vi.mocked(setEventOverride).mockResolvedValue(undefined)
  vi.mocked(revertEventOverride).mockResolvedValue(undefined)
})

describe('TimelineView rendering', () => {
  it('renders one row per lane in order, with events placed in date order', async () => {
    events = [
      ev('late', '後來', day(419, 1, 1), 'l2'),
      ev('early', '先前', day(416, 2, 3), 'l2'),
      ev('main', '主線開始', day(415, 1, null), 'l1'),
    ]
    const { wrapper } = await mountView()
    const names = wrapper.findAll('.tlv__name').map((n) => n.text())
    expect(names).toEqual(['', '主線', '林默'])
    const lane2 = wrapper.findAll('.tlv__row')[2]
    expect(lane2.findAll('.tlv__ev').map((b) => b.find('.tlv__text').text())).toEqual(['先前', '後來'])
  })

  it('shows an empty state and no lanes when there are no events', async () => {
    const { wrapper } = await mountView()
    expect(wrapper.find('.tlv__empty').exists()).toBe(true)
    expect(wrapper.find('.tlv__scroll').exists()).toBe(false)
  })

  it('lists unscheduled events in the tray and keeps them off the axis', async () => {
    events = [ev('a', '舊塔的火', null, 'l1'), ev('b', '已排程', day(417, 1, 1), 'l1')]
    const { wrapper } = await mountView()
    expect(wrapper.find('.tlv__tray').text()).toContain('舊塔的火')
    expect(wrapper.findAll('.tlv__ev').map((b) => b.find('.tlv__text').text())).toEqual(['已排程'])
  })

  it('reports a failed load through the toast, not inline', async () => {
    vi.mocked(listEvents).mockRejectedValueOnce(new Error('boom'))
    const { wrapper, pushError } = await mountView()
    expect(pushError).toHaveBeenCalled()
    expect(wrapper.find('.tlv__empty').exists()).toBe(false)
    expect(wrapper.find('.tlv__scroll').exists()).toBe(false)
  })
})

describe('TimelineView create flow', () => {
  it('creates a scheduled event from the form and selects it', async () => {
    const created = ev('new', '倉庫之夜', day(417, 3, 14), null).event
    vi.mocked(createEvent).mockResolvedValueOnce(created)
    events = []
    const { wrapper } = await mountView()
    events = [ev('new', '倉庫之夜', day(417, 3, 14), null)]
    vi.mocked(listEvents).mockImplementation(async () => events)

    await wrapper.find('.nl-btn--primary').trigger('click')
    await wrapper.find('.tef input[type="text"]').setValue('  倉庫之夜 ')
    const numbers = wrapper.findAll('.tef input[type="number"]')
    await numbers[0].setValue('417')
    await numbers[1].setValue('3')
    await numbers[2].setValue('14')
    await wrapper.find('.tef').trigger('submit')
    await flushPromises()

    expect(createEvent).toHaveBeenCalledWith({
      title: '倉庫之夜',
      laneId: null,
      start: { year: 417, month: 3, day: 14, hour: null },
      end: null,
      precision: 'day',
      locationEntryId: null,
      sceneId: null,
      description: null,
      image: null,
      participants: [],
    })
    expect(wrapper.find('.tlv__panel .tef__mode').text()).toContain('事件')
  })

  it('refuses an empty title on submit, flags the field and reports one toast', async () => {
    const { wrapper, push } = await mountView()
    await wrapper.find('.nl-btn--primary').trigger('click')
    await wrapper.find('.tef').trigger('submit')
    await flushPromises()

    expect(createEvent).not.toHaveBeenCalled()
    expect(wrapper.find('.tef input[type="text"]').attributes('aria-invalid')).toBe('true')
    expect(push).toHaveBeenCalledWith(expect.stringContaining('標題不可為空'), 'error')
  })

  it('reports a backend write failure through the toast', async () => {
    vi.mocked(createEvent).mockRejectedValueOnce(new Error('disk full'))
    const { wrapper, pushError } = await mountView()
    await wrapper.find('.nl-btn--primary').trigger('click')
    await wrapper.find('.tef input[type="text"]').setValue('新事件')
    await wrapper.find('.tef').trigger('submit')
    await flushPromises()
    expect(pushError).toHaveBeenCalled()
  })

  it('adds a lane through createLane and rejects a blank name', async () => {
    const { wrapper, push } = await mountView()
    await wrapper.find('.tlv__lane-add').trigger('submit')
    expect(push).toHaveBeenCalledWith(expect.stringContaining('軌道名稱不可為空'), 'error')
  })
})

describe('TimelineView group rules', () => {
  const inherited = ev('g1', '群組事件', day(417, 3, 14), 'l1', 'group')

  it('opens an inherited event read-only, with override actions', async () => {
    events = [inherited]
    const { wrapper } = await mountView()
    await wrapper.find('.tlv__ev').trigger('click')
    await flushPromises()

    expect(wrapper.find('.tef .nl-tag').text()).toContain('↓ 群組')
    expect(wrapper.find('.tef input[type="text"]').attributes('disabled')).toBeDefined()
    expect(wrapper.find('button[aria-label^="覆寫標題"]').exists()).toBe(true)
  })

  it('writes one override per field and never calls updateEvent for an inherited event', async () => {
    events = [inherited]
    const { wrapper } = await mountView()
    await wrapper.find('.tlv__ev').trigger('click')
    await flushPromises()

    await wrapper.find('button[aria-label^="覆寫標題"]').trigger('click')
    await flushPromises()
    expect(setEventOverride).toHaveBeenCalledTimes(1)
    expect(setEventOverride).toHaveBeenCalledWith('g1', 'title', '"群組事件"')
    expect(updateEvent).not.toHaveBeenCalled()
  })

  it('overrides the date fields together as one action', async () => {
    events = [inherited]
    const { wrapper } = await mountView()
    await wrapper.find('.tlv__ev').trigger('click')
    await flushPromises()
    await wrapper.find('button[aria-label^="覆寫日期"]').trigger('click')
    await flushPromises()

    expect(setEventOverride).toHaveBeenCalledWith('g1', 'start', JSON.stringify(inherited.event.start))
    expect(setEventOverride).toHaveBeenCalledWith('g1', 'end', 'null')
    expect(setEventOverride).toHaveBeenCalledWith('g1', 'precision', '"day"')
  })

  it('saves only the changed overridden field of an inherited event', async () => {
    events = [{ ...inherited, source: 'overridden', overriddenFields: ['title'] }]
    const { wrapper } = await mountView()
    await wrapper.find('.tlv__ev').trigger('click')
    await flushPromises()
    await wrapper.find('.tlv__panel button.nl-btn--secondary').trigger('click')
    await wrapper.find('.tef input[type="text"]').setValue('新標題')
    await wrapper.find('.tef').trigger('submit')
    await flushPromises()

    expect(setEventOverride).toHaveBeenCalledTimes(1)
    expect(setEventOverride).toHaveBeenCalledWith('g1', 'title', '"新標題"')
    expect(updateEvent).not.toHaveBeenCalled()
  })

  it('reverts an overridden field through revertEventOverride', async () => {
    events = [{ ...inherited, source: 'overridden', overriddenFields: ['title'] }]
    const { wrapper } = await mountView()
    await wrapper.find('.tlv__ev').trigger('click')
    await flushPromises()
    await wrapper.find('button[aria-label^="還原標題"]').trigger('click')
    await flushPromises()
    expect(revertEventOverride).toHaveBeenCalledWith('g1', 'title')
  })

  it('hides the scene picker in a group window', async () => {
    const { wrapper } = await mountView('group')
    await wrapper.find('.nl-btn--primary').trigger('click')
    expect(wrapper.text()).not.toContain('對應稿件')
    expect(getManuscriptTree).not.toHaveBeenCalled()
  })
})
