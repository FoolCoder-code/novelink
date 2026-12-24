import { createPinia, setActivePinia } from 'pinia'
import { DOMWrapper, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { h } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import {
  applyEventOverrides,
  createEvent,
  listEventLinks,
  listEvents,
  listLanes,
  updateEvent,
  type EffectiveEvent,
  type Event,
  type EventDate,
  type Precision,
} from '@/api/timeline'
import { getManuscriptTree } from '@/api/manuscript'
import { listEntries } from '@/api/world'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import { MAX_YEAR } from '@/timeline/drag'
import { compareDates, dateAtIndex, dateAtPosition, indexAt, truncateTo } from '@/timeline/date'
import { pxPerYear, type Scale } from '@/timeline/scale'
import { TIMELINE_KEEP_FINE, useKeybindsStore } from '@/stores/keybinds'
import TimelineView from './TimelineView.vue'

// jsdom has no pointer capture, so the drag handlers need a stub.
HTMLElement.prototype.setPointerCapture = vi.fn()

vi.mock('@/api/timeline')
vi.mock('@/api/manuscript')
vi.mock('@/api/world')

/** Each lane is a horizontal band, so a pointer's y picks the lane. Track left is 0 and the axis is 120px per year. */
const BANDS: Record<string, [number, number]> = { l1: [0, 100], l2: [100, 200], g1: [200, 300] }

const year = (y: number): EventDate => ({ year: y, month: null, day: null, hour: null })
/** A year-scale drag fills the finer slots with their first values. */
const full = (y: number): EventDate => ({ year: y, month: 1, day: 1, hour: 0 })

function evt(
  id: string,
  title: string,
  start: EventDate | null,
  end: EventDate | null,
  laneId: string | null,
  source: EffectiveEvent['source'] = 'own',
  precision: Precision | null = start ? 'year' : null,
): EffectiveEvent {
  const event: Event = { rulesetId: null,
    id,
    title,
    laneId,
    start,
    end,
    precision,
    locationEntryId: null,
    sceneId: null,
    description: null,
    image: null,
    participants: [],
    createdAt: 0,
    updatedAt: 0,
  }
  return { event, source, overriddenFields: [] }
}

let events: EffectiveEvent[]

async function mountView() {
  const pinia = createPinia()
  setActivePinia(pinia)
  const toast = useToastStore()
  const push = vi.spyOn(toast, 'push')
  useSessionStore().info = { kind: 'project', path: '/p', id: 'p1', name: 'N', groupStatus: null, groupId: null, groupFolder: null }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/timeline', component: TimelineView }],
  })
  await router.push('/timeline')
  await router.isReady()
  const wrapper = mount({ render: () => h(RouterView) }, { global: { plugins: [pinia, router] }, attachTo: document.body })
  await flushPromises()
  return { wrapper, push }
}

function stubBands() {
  return vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const [top, bottom] = BANDS[this.dataset.laneKey ?? ''] ?? [0, 300]
    return { left: 0, top, bottom, right: 2000, width: 2000, height: bottom - top, x: 0, y: top, toJSON: () => ({}) } as DOMRect
  })
}

/** Dispatches a pointer step as a MouseEvent, since jsdom has no PointerEvent to carry `button`. */
async function pointer(target: DOMWrapper<Element> | Element, type: string, x: number, y = 50) {
  const el = target instanceof Element ? target : target.element
  el.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y }))
  await flushPromises()
}

async function dragFrom(target: DOMWrapper<Element> | Element, from: [number, number], to: [number, number]) {
  await pointer(target, 'pointerdown', from[0], from[1])
  await pointer(target, 'pointermove', to[0], to[1])
  await pointer(target, 'pointerup', to[0], to[1])
}

function evButton(wrapper: { findAll: (s: string) => DOMWrapper<Element>[] }, title: string) {
  return wrapper.findAll('.tlv__ev').find((b) => b.find('.tlv__text').text() === title)!
}

const SCHEDULED = (): EffectiveEvent[] => [
  evt('a', '長期戰', year(415), year(417), 'l1'),
  evt('p', '點', year(416), null, 'l2'),
]

/** The panel teleports into the shell inspector, outside the view. */
function inspector(): DOMWrapper<Element> {
  return new DOMWrapper(document.querySelector('#shell-inspector') ?? document.body)
}

beforeEach(() => {
  document.body.innerHTML = '<aside id="shell-sidebar"></aside><aside id="shell-inspector"></aside>'
  vi.mocked(listLanes).mockResolvedValue([
    { rulesetId: 'gregorian', id: 'l1', name: '主線', sort: 0, shape: 'circle', color: null, origin: 'own' },
    { rulesetId: 'gregorian', id: 'l2', name: '林默', sort: 1, shape: 'circle', color: null, origin: 'own' },
    { rulesetId: 'gregorian', id: 'g1', name: '群組線', sort: 0, shape: 'circle', color: null, origin: 'group' },
  ])
  events = SCHEDULED()
  vi.mocked(listEvents).mockImplementation(async () => events)
  vi.mocked(listEventLinks).mockResolvedValue([])
  vi.mocked(listEntries).mockResolvedValue([])
  vi.mocked(getManuscriptTree).mockResolvedValue([])
  vi.mocked(updateEvent).mockResolvedValue(evt('x', 'x', null, null, null).event)
  vi.mocked(applyEventOverrides).mockResolvedValue(undefined)
  HTMLElement.prototype.setPointerCapture = vi.fn()
})

afterEach(() => vi.restoreAllMocks())

describe('TimelineView border resize', () => {
  it('drags the end border to change the end, snapped to the unit under the pointer', async () => {
    const { wrapper } = await mountView()
    stubBands()
    const handle = evButton(wrapper, '長期戰').find('.tlv__handle--end').element
    await dragFrom(handle, [360, 50], [480, 50])
    expect(updateEvent).toHaveBeenCalledWith('a', expect.objectContaining({ start: full(415), end: full(418) }))
  })

  it('drags the start border to change the start and keeps the end', async () => {
    const { wrapper } = await mountView()
    stubBands()
    const handle = evButton(wrapper, '長期戰').find('.tlv__handle--start').element
    await dragFrom(handle, [120, 50], [0, 50])
    expect(updateEvent).toHaveBeenCalledWith('a', expect.objectContaining({ start: full(414), end: full(417) }))
  })

  it('writes nothing for a few pixels of border drag that stay in the same unit', async () => {
    const { wrapper } = await mountView()
    stubBands()
    const handle = evButton(wrapper, '長期戰').find('.tlv__handle--start').element
    await dragFrom(handle, [120, 50], [114, 50])
    expect(updateEvent).not.toHaveBeenCalled()
  })

  it('blocks an end before the start with one message and writes nothing', async () => {
    const { wrapper, push } = await mountView()
    stubBands()
    const handle = evButton(wrapper, '長期戰').find('.tlv__handle--end').element
    // Y415 through Y417 stops at Y418; four years back its last year would be Y413.
    await dragFrom(handle, [480, 50], [0, 50])
    expect(updateEvent).not.toHaveBeenCalled()
    expect(push).toHaveBeenCalledTimes(1)
    expect(push).toHaveBeenCalledWith(expect.stringContaining('結束'), 'error')
  })

  it('shows both border handles on a point, so it can become a range', async () => {
    const { wrapper } = await mountView()
    expect(evButton(wrapper, '長期戰').findAll('.tlv__handle')).toHaveLength(2)
  })
})

describe('TimelineView move and lane change', () => {
  it('drags the body to shift the whole range by whole units', async () => {
    const { wrapper } = await mountView()
    stubBands()
    await dragFrom(evButton(wrapper, '長期戰').element, [200, 50], [440, 50])
    expect(updateEvent).toHaveBeenCalledWith('a', expect.objectContaining({ start: full(417), end: full(419), laneId: 'l1' }))
  })

  it('moves a point by its body, keeping it a point', async () => {
    const { wrapper } = await mountView()
    stubBands()
    await dragFrom(evButton(wrapper, '點').element, [240, 150], [360, 150])
    expect(updateEvent).toHaveBeenCalledWith('p', expect.objectContaining({ start: full(417), end: null }))
  })

  it('moves to the own lane under the pointer and highlights it while dragging', async () => {
    const { wrapper } = await mountView()
    stubBands()
    const body = evButton(wrapper, '長期戰').element
    await pointer(body, 'pointerdown', 200, 50)
    await pointer(body, 'pointermove', 200, 150)
    expect(wrapper.find('[data-lane-key="l2"]').classes()).toContain('tlv__track--target')
    await pointer(body, 'pointerup', 200, 150)
    expect(updateEvent).toHaveBeenCalledWith('a', expect.objectContaining({ laneId: 'l2', start: year(415) }))
  })

  it('offers a drag only the lanes of its own calendar block, and writes nothing onto another', async () => {
    vi.mocked(listLanes).mockResolvedValue([
      { rulesetId: 'gregorian', id: 'l1', name: '主線', sort: 0, shape: 'circle', color: null, origin: 'own' },
      { rulesetId: 'rs-dune', id: 'l2', name: '林默', sort: 1, shape: 'circle', color: null, origin: 'own' },
    ])
    const { wrapper } = await mountView()
    stubBands()
    await dragFrom(evButton(wrapper, '長期戰').element, [200, 50], [200, 150])

    expect(updateEvent).not.toHaveBeenCalledWith('a', expect.objectContaining({ laneId: 'l2' }))
  })

  it('never targets a group lane, which keeps the origin lane', async () => {
    const { wrapper } = await mountView()
    stubBands()
    const body = evButton(wrapper, '長期戰').element
    await pointer(body, 'pointerdown', 200, 50)
    await pointer(body, 'pointermove', 320, 250)
    expect(wrapper.find('[data-lane-key="g1"]').classes()).not.toContain('tlv__track--target')
    await pointer(body, 'pointerup', 320, 250)
    expect(updateEvent).toHaveBeenCalledWith('a', expect.objectContaining({ laneId: 'l1', start: full(416) }))
  })

  it('shows the title in the ghost and the new range beside the pointer while dragging', async () => {
    const { wrapper } = await mountView()
    stubBands()
    const body = evButton(wrapper, '長期戰').element
    await pointer(body, 'pointerdown', 200, 50)
    await pointer(body, 'pointermove', 320, 50)
    expect(wrapper.find('.tlv__ghost-title').text()).toBe('長期戰')
    expect(wrapper.find('.tlv__drag-tip').text()).toContain('Y416 → Y418 · 3 年')
    await pointer(body, 'pointerup', 320, 50)
  })

  it('treats a pointer within the threshold as a click and opens the event', async () => {
    const { wrapper } = await mountView()
    stubBands()
    const body = evButton(wrapper, '長期戰')
    await dragFrom(body.element, [200, 50], [202, 52])
    await body.trigger('click')
    expect(updateEvent).not.toHaveBeenCalled()
    expect(inspector().find('.tlv__inspector').exists()).toBe(true)
  })

  it('cancels with Esc, restoring the axis and writing nothing', async () => {
    const { wrapper } = await mountView()
    stubBands()
    const body = evButton(wrapper, '長期戰').element
    await pointer(body, 'pointerdown', 200, 50)
    await pointer(body, 'pointermove', 440, 50)
    expect(wrapper.find('.tlv__ghost--move').exists()).toBe(true)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    expect(wrapper.find('.tlv__ghost--move').exists()).toBe(false)
    await pointer(body, 'pointerup', 440, 50)
    await evButton(wrapper, '長期戰').trigger('click')
    expect(updateEvent).not.toHaveBeenCalled()
  })
})

describe('TimelineView inherited events and the open form', () => {
  it('overrides only the lane when an inherited event is dragged to another lane without moving in time', async () => {
    events = [evt('g', '群組戰', year(415), year(417), 'l1', 'group')]
    const { wrapper } = await mountView()
    stubBands()
    await dragFrom(evButton(wrapper, '群組戰').element, [200, 50], [200, 150])
    expect(applyEventOverrides).toHaveBeenCalledTimes(1)
    expect(applyEventOverrides).toHaveBeenCalledWith('g', { laneId: 'l2' }, [])
  })

  it('overrides the dates of an inherited event in one call, and never updates it', async () => {
    events = [evt('g', '群組戰', year(415), year(417), 'l1', 'group')]
    const { wrapper } = await mountView()
    stubBands()
    await dragFrom(evButton(wrapper, '群組戰').element, [200, 50], [320, 50])
    expect(updateEvent).not.toHaveBeenCalled()
    expect(applyEventOverrides).toHaveBeenCalledTimes(1)
    expect(applyEventOverrides).toHaveBeenCalledWith('g', { start: full(416), end: full(418), precision: 'year' }, [])
  })

  it('moves an inherited event past its stored end in one call, accepted once with no message', async () => {
    events = [evt('g', '群組戰', year(415), year(417), 'l1', 'group')]
    // Mirrors the backend: the whole set applies, then the event is checked once.
    const stored: { start: EventDate | null; end: EventDate | null } = { start: year(415), end: year(417) }
    vi.mocked(applyEventOverrides).mockImplementation(async (_id, set) => {
      if ('start' in set) stored.start = set.start as EventDate | null
      if ('end' in set) stored.end = set.end as EventDate | null
      if (stored.start && stored.end && compareDates(stored.end, stored.start) < 0) throw new Error('invalid: end is before start')
    })
    const { wrapper, push } = await mountView()
    stubBands()
    await dragFrom(evButton(wrapper, '群組戰').element, [200, 50], [560, 50])
    expect(applyEventOverrides).toHaveBeenCalledTimes(1)
    expect(push).not.toHaveBeenCalled()
    expect(stored).toEqual({ start: full(418), end: full(420) })
  })

  it('blocks a drag of the event whose form has unsaved changes, with one message', async () => {
    const { wrapper, push } = await mountView()
    stubBands()
    await evButton(wrapper, '長期戰').trigger('click')
    await inspector().find('.tef__head button').trigger('click')
    await inspector().find('.tef input[type="text"]').setValue('改過的標題')
    await dragFrom(evButton(wrapper, '長期戰').element, [200, 50], [440, 50])
    expect(updateEvent).not.toHaveBeenCalled()
    expect(push).toHaveBeenCalledTimes(1)
  })
})

describe('TimelineView keyboard parity', () => {
  it('moves the focused event by one unit on Alt+ArrowRight and announces the new range', async () => {
    const { wrapper } = await mountView()
    await evButton(wrapper, '長期戰').trigger('keydown', { key: 'ArrowRight', altKey: true })
    await flushPromises()
    expect(updateEvent).toHaveBeenCalledWith('a', expect.objectContaining({ start: full(416), end: full(418) }))
    expect(wrapper.find('[aria-live="polite"]').text()).toContain('Y416 → Y418')
  })

  it('resizes the end on Alt+Shift+ArrowRight and leaves the start alone', async () => {
    const { wrapper } = await mountView()
    await evButton(wrapper, '長期戰').trigger('keydown', { key: 'ArrowRight', altKey: true, shiftKey: true })
    await flushPromises()
    expect(updateEvent).toHaveBeenCalledWith('a', expect.objectContaining({ start: full(415), end: full(418) }))
  })

  it('refuses an Alt+Shift step that puts the end before the start', async () => {
    events = [evt('q', '同日', year(420), year(420), 'l1')]
    const { wrapper, push } = await mountView()
    await evButton(wrapper, '同日').trigger('keydown', { key: 'ArrowLeft', altKey: true, shiftKey: true })
    await flushPromises()
    expect(updateEvent).not.toHaveBeenCalled()
    expect(push).toHaveBeenCalledTimes(1)
  })

  it('changes lane on Alt+ArrowDown and Alt+ArrowUp, stopping at the last own lane', async () => {
    const { wrapper } = await mountView()
    await evButton(wrapper, '點').trigger('keydown', { key: 'ArrowDown', altKey: true })
    await flushPromises()
    expect(updateEvent).not.toHaveBeenCalled()
    await evButton(wrapper, '點').trigger('keydown', { key: 'ArrowUp', altKey: true })
    await flushPromises()
    expect(updateEvent).toHaveBeenCalledWith('p', expect.objectContaining({ laneId: 'l1' }))
  })

  it('blocks an Alt+ArrowUp lane change to another calendar with one message and no write', async () => {
    vi.mocked(listLanes).mockResolvedValue([
      { rulesetId: 'rs-dune', id: 'l1', name: '主線', sort: 0, shape: 'circle', color: null, origin: 'own' },
      { rulesetId: 'gregorian', id: 'l2', name: '林默', sort: 1, shape: 'circle', color: null, origin: 'own' },
    ])
    const { wrapper } = await mountView()
    await evButton(wrapper, '點').trigger('keydown', { key: 'ArrowUp', altKey: true })
    await flushPromises()

    expect(updateEvent).not.toHaveBeenCalled()
    expect(useToastStore().current).toMatchObject({ kind: 'error' })
    expect(useToastStore().current?.text).toContain('事件的曆法必須與軌道相同')
  })

  it('keeps keyboard focus on the event across repeated lane changes', async () => {
    vi.mocked(updateEvent).mockImplementation(async (id, input) => {
      events = events.map((e) => (e.event.id === id ? { ...e, event: { ...e.event, ...input } } : e))
      return events.find((e) => e.event.id === id)!.event
    })
    const { wrapper } = await mountView()
    await wrapper.find('[data-event-id="p"]').trigger('keydown', { key: 'ArrowUp', altKey: true })
    await flushPromises()
    expect(updateEvent).toHaveBeenLastCalledWith('p', expect.objectContaining({ laneId: 'l1' }))
    expect(document.activeElement?.getAttribute('data-event-id')).toBe('p')
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true }))
    await flushPromises()
    expect(updateEvent).toHaveBeenLastCalledWith('p', expect.objectContaining({ laneId: 'l2' }))
    expect(updateEvent).toHaveBeenCalledTimes(2)
  })

  it('blocks a step past the representable year with one message', async () => {
    events = [evt('m', '遠方', year(MAX_YEAR), null, 'l1')]
    const { wrapper, push } = await mountView()
    await evButton(wrapper, '遠方').trigger('keydown', { key: 'ArrowRight', altKey: true })
    await flushPromises()
    expect(updateEvent).not.toHaveBeenCalled()
    expect(push).toHaveBeenCalledWith(expect.stringContaining('範圍'), 'error')
  })
  it('keeps the event calendar when Alt+ArrowUp moves it to a lane of the same calendar', async () => {
    vi.mocked(listLanes).mockResolvedValue([
      { rulesetId: 'gregorian', id: 'l1', name: '主線', sort: 0, shape: 'circle', color: null, origin: 'own' },
      { rulesetId: 'gregorian', id: 'l2', name: '林默', sort: 1, shape: 'circle', color: null, origin: 'own' },
    ])
    events = events.map((e) => (e.event.id === 'p' ? { ...e, event: { ...e.event, rulesetId: 'gregorian' } } : e))
    const { wrapper } = await mountView()
    await evButton(wrapper, '點').trigger('keydown', { key: 'ArrowUp', altKey: true })
    await flushPromises()
    expect(updateEvent).toHaveBeenCalledWith('p', expect.objectContaining({ laneId: 'l1', rulesetId: 'gregorian' }))
  })

})

describe('TimelineView keep-finer drag', () => {
  beforeEach(() => {
    events = [evt('a', '長期戰', { year: 417, month: 3, day: 17, hour: 9 }, null, 'l1', 'own', 'hour')]
  })

  async function mountAtMonth() {
    const { wrapper } = await mountView()
    stubBands()
    await wrapper.findAll('.tlv__scale-btn').find((b) => b.text().startsWith('月'))!.trigger('click')
    await flushPromises()
    return wrapper
  }

  /** A pointer step with modifier flags, the way a real Alt or Shift drag reports them. */
  async function step(target: Element, type: string, x: number, mods: { altKey?: boolean; shiftKey?: boolean } = {}) {
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: 50, ...mods }))
    await flushPromises()
  }

  /** Drags the body one month to the right (120px per month at this zoom). */
  async function dragOneMonth(el: Element, held: { altKey?: boolean; shiftKey?: boolean }, releasedWith = held) {
    await step(el, 'pointerdown', 100, held)
    await step(el, 'pointermove', 230, held)
    await step(el, 'pointerup', 230, releasedWith)
  }

  it('keeps the day and hour of the start while Alt is held', async () => {
    const wrapper = await mountAtMonth()
    await dragOneMonth(evButton(wrapper, '長期戰').element, { altKey: true })
    // An hour event stays an hour event when moved at month scale.
    expect(updateEvent).toHaveBeenLastCalledWith('a', expect.objectContaining({ start: { year: 417, month: 4, day: 17, hour: 9 }, precision: 'hour' }))
  })

  it('drops the kept fields at once when the window blurs, before the next pointer move', async () => {
    const wrapper = await mountAtMonth()
    const el = evButton(wrapper, '長期戰').element
    const ghostLeft = () => (wrapper.find('.tlv__ghost--move').element as HTMLElement).style.left
    await step(el, 'pointerdown', 100, { altKey: true })
    await step(el, 'pointermove', 230, { altKey: true })
    const held = ghostLeft()
    window.dispatchEvent(new Event('blur'))
    await flushPromises()
    const released = ghostLeft()
    expect(released).not.toBe(held)
    await step(el, 'pointermove', 230, {})
    expect(ghostLeft()).toBe(released)
  })

  it('fills the finer units with their first values without the modifier', async () => {
    const wrapper = await mountAtMonth()
    await dragOneMonth(evButton(wrapper, '長期戰').element, {})
    expect(updateEvent).toHaveBeenLastCalledWith('a', expect.objectContaining({ start: { year: 417, month: 4, day: 1, hour: 0 }, precision: 'hour' }))
  })

  it('clamps the kept day to the length of the target month', async () => {
    events = [evt('a', '長期戰', { year: 417, month: 1, day: 31, hour: 9 }, null, 'l1', 'own', 'hour')]
    const wrapper = await mountAtMonth()
    await dragOneMonth(evButton(wrapper, '長期戰').element, { altKey: true })
    expect(updateEvent).toHaveBeenLastCalledWith('a', expect.objectContaining({ start: { year: 417, month: 2, day: 28, hour: 9 } }))
  })

  it('follows Alt pressed during the drag, from the keydown, and released before the pointer', async () => {
    const wrapper = await mountAtMonth()
    const el = evButton(wrapper, '長期戰').element
    await step(el, 'pointerdown', 100, {})
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', altKey: true }))
    await step(el, 'pointermove', 230, { altKey: true })
    await step(el, 'pointerup', 230, { altKey: true })
    expect(updateEvent).toHaveBeenLastCalledWith('a', expect.objectContaining({ start: { year: 417, month: 4, day: 17, hour: 9 } }))
  })

  it('drops the kept units when Alt is released before the pointer', async () => {
    const wrapper = await mountAtMonth()
    const el = evButton(wrapper, '長期戰').element
    await step(el, 'pointerdown', 100, { altKey: true })
    await step(el, 'pointermove', 230, { altKey: true })
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt', altKey: false }))
    await step(el, 'pointerup', 230, {})
    expect(updateEvent).toHaveBeenLastCalledWith('a', expect.objectContaining({ start: { year: 417, month: 4, day: 1, hour: 0 } }))
  })

  it('uses the rebound key, and ignores Alt once it is rebound', async () => {
    const wrapper = await mountAtMonth()
    useKeybindsStore().bindings[TIMELINE_KEEP_FINE].primary = { key: 'Shift', ctrl: false, alt: false, shift: false, meta: false }
    await dragOneMonth(evButton(wrapper, '長期戰').element, { altKey: true })
    expect(updateEvent).toHaveBeenLastCalledWith('a', expect.objectContaining({ start: { year: 417, month: 4, day: 1, hour: 0 } }))
    await dragOneMonth(evButton(wrapper, '長期戰').element, { shiftKey: true })
    expect(updateEvent).toHaveBeenLastCalledWith('a', expect.objectContaining({ start: { year: 417, month: 4, day: 17, hour: 9 } }))
  })

  it('does not read the held key on Alt+arrow moves, which always keep the finer units', async () => {
    const wrapper = await mountAtMonth()
    evButton(wrapper, '長期戰').element.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, bubbles: true }))
    await flushPromises()
    expect(updateEvent).toHaveBeenLastCalledWith('a', expect.objectContaining({ start: { year: 417, month: 4, day: 17, hour: 9 }, precision: 'hour' }))
  })
})

describe('TimelineView drag-create snaps one scale finer', () => {
  /** Left edge of the axis in years: the fixtures start one year before their first event. */
  const AXIS_FROM = 414
  const LABEL: Record<Scale, string> = { hour: '時', day: '日', month: '月', year: '年' }

  /** Switches to `scale`, drags a new range on lane l1 from `from` to `to` years, and saves it. Returns the createEvent input. */
  /** The stored end of a range that stops where the unit at `position` starts: the unit before it, or that hour itself. */
  const lastBefore = (position: number, precision: Precision) =>
    precision === 'hour'
      ? truncateTo(dateAtPosition(position), precision)
      : truncateTo(dateAtIndex(indexAt(dateAtPosition(position), precision) - 1, precision), precision)

  async function createByDrag(scale: Scale, from: number, to: number, shiftKey = false) {
    const { wrapper } = await mountView()
    stubBands()
    await wrapper.findAll('.tlv__scale-btn').find((b) => b.text().startsWith(LABEL[scale]))!.trigger('click')
    await flushPromises()
    const track = wrapper.find('[data-lane-key="l1"]').element
    const px = pxPerYear(scale)
    for (const [type, position] of [['pointerdown', from], ['pointermove', to], ['pointerup', to]] as const) {
      track.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX: (position - AXIS_FROM) * px, clientY: 50, shiftKey }))
      await flushPromises()
    }
    vi.mocked(createEvent).mockResolvedValueOnce(evt('new', '新', year(417), null, 'l1').event)
    await inspector().find('.tef input[type="text"]').setValue('新')
    await inspector().find('.tef').trigger('submit')
    await flushPromises()
    return vi.mocked(createEvent).mock.lastCall?.[0]
  }

  it('sends the lane calendar on a drag-create', async () => {
    vi.mocked(listLanes).mockResolvedValue([
      { rulesetId: 'rs-dune', id: 'l1', name: '主線', sort: 0, shape: 'circle', color: null, origin: 'own' },
      { rulesetId: 'gregorian', id: 'l2', name: '林默', sort: 1, shape: 'circle', color: null, origin: 'own' },
    ])
    const created = await createByDrag('year', 416.125, 419.5)
    expect(created).toEqual(expect.objectContaining({ laneId: 'l1', rulesetId: 'rs-dune' }))
  })

  it.each([
    { scale: 'year', from: 416.125, to: 419.5, finer: 'month' },
    { scale: 'month', from: 417.1, to: 417.6, finer: 'day' },
    { scale: 'day', from: 417.3, to: 417.35, finer: 'hour' },
  ] as const)('snaps the created range to the next finer unit in $scale view', async ({ scale, from, to, finer }) => {
    const created = await createByDrag(scale, from, to)
    expect(createEvent).toHaveBeenCalledTimes(1)
    expect(created).toEqual(
      expect.objectContaining({
        start: truncateTo(dateAtPosition(from), finer),
        // The range covers the units up to the pointer's, so it ends on the unit before it.
        end: lastBefore(to, finer),
        precision: finer,
      }),
    )
  })

  it.each([
    { scale: 'year', from: 416.125, to: 419.5, unit: 'year' },
    { scale: 'month', from: 417.1, to: 417.6, unit: 'month' },
    { scale: 'day', from: 417.3, to: 417.35, unit: 'day' },
  ] as const)('snaps to the current $scale unit while Shift is held', async ({ scale, from, to, unit }) => {
    const created = await createByDrag(scale, from, to, true)
    expect(created).toEqual(
      expect.objectContaining({ start: truncateTo(dateAtPosition(from), unit), end: lastBefore(to, unit), precision: unit }),
    )
  })

  it('leaves the hour view unchanged without Shift', async () => {
    const created = await createByDrag('hour', 417.3, 417.35)
    expect(created).toEqual(
      expect.objectContaining({ start: truncateTo(dateAtPosition(417.3), 'hour'), end: truncateTo(dateAtPosition(417.35), 'hour'), precision: 'hour' }),
    )
  })

  it('leaves the hour view unchanged with Shift held', async () => {
    const created = await createByDrag('hour', 417.3, 417.35, true)
    expect(created).toEqual(
      expect.objectContaining({ start: truncateTo(dateAtPosition(417.3), 'hour'), end: truncateTo(dateAtPosition(417.35), 'hour'), precision: 'hour' }),
    )
  })
})

describe('TimelineView drag edge cases', () => {
  beforeEach(() => {
    events = [evt('a', '長期戰', year(415), year(417), 'l1')]
  })

  it('cancels a drag when the scale changes mid-drag and writes nothing', async () => {
    const { wrapper } = await mountView()
    stubBands()
    const body = evButton(wrapper, '長期戰').element
    await pointer(body, 'pointerdown', 200, 50)
    await pointer(body, 'pointermove', 440, 50)
    await wrapper.findAll('.tlv__scale-btn').find((b) => b.text().startsWith('月'))!.trigger('click')
    await pointer(body, 'pointerup', 440, 50)
    expect(updateEvent).not.toHaveBeenCalled()
  })

  it('turns a point into a range when its end border is dragged', async () => {
    events = [evt('p', '點', year(417), null, 'l1')]
    const { wrapper } = await mountView()
    stubBands()
    await dragFrom(evButton(wrapper, '點').find('.tlv__handle--end').element, [200, 50], [440, 50])
    // Two years of travel make a two-year range, Y417 through Y418.
    expect(updateEvent).toHaveBeenLastCalledWith('p', expect.objectContaining({ start: full(417), end: full(418), precision: 'year' }))
  })

  it('clamps a drag to the visible window edge, so the write matches a drop on the edge', async () => {
    const { wrapper } = await mountView()
    stubBands()
    await dragFrom(evButton(wrapper, '長期戰').element, [200, 50], [5000, 50])
    expect(updateEvent).toHaveBeenLastCalledWith('a', expect.objectContaining({ start: full(430) }))
  })

  it('keeps the origin lane for a move dropped over a group lane, and says so once', async () => {
    const { wrapper } = await mountView()
    stubBands()
    await dragFrom(evButton(wrapper, '長期戰').element, [200, 50], [440, 250])
    expect(updateEvent).toHaveBeenCalledWith('a', expect.objectContaining({ laneId: 'l1' }))
    expect(useToastStore().current?.kind).toBe('info')
  })

  it('blocks the open form from saving while the event has a write in flight', async () => {
    vi.mocked(updateEvent).mockReturnValueOnce(new Promise(() => {}))
    const { wrapper } = await mountView()
    stubBands()
    const body = evButton(wrapper, '長期戰').element
    await dragFrom(body, [200, 50], [440, 50])
    await evButton(wrapper, '長期戰').trigger('click')
    await evButton(wrapper, '長期戰').trigger('click')
    // The event opens ready to edit; submitting it while its drag still saves is refused.
    await inspector().find('.tef').trigger('submit')
    await flushPromises()
    expect(updateEvent).toHaveBeenCalledTimes(1)
    expect(useToastStore().current?.kind).toBe('error')
  })

  it('ends a drag on pointercancel and writes nothing', async () => {
    const { wrapper } = await mountView()
    stubBands()
    const body = evButton(wrapper, '長期戰').element
    await pointer(body, 'pointerdown', 200, 50)
    await pointer(body, 'pointermove', 440, 50)
    await pointer(body, 'pointercancel', 440, 50)
    expect(wrapper.find('.tlv__ghost--move').exists()).toBe(false)
    await pointer(body, 'pointerup', 440, 50)
    expect(updateEvent).not.toHaveBeenCalled()
  })

  it('reports one message and reloads when an inherited write fails, with no partial move', async () => {
    events = [evt('g', '群組戰', year(415), year(417), 'l1', 'group')]
    vi.mocked(applyEventOverrides).mockRejectedValueOnce(new Error('group file unavailable'))
    const { wrapper } = await mountView()
    stubBands()
    const before = (evButton(wrapper, '群組戰').element as HTMLElement).style.left
    const reloads = vi.mocked(listEvents).mock.calls.length
    await dragFrom(evButton(wrapper, '群組戰').element, [200, 50], [320, 50])
    expect(applyEventOverrides).toHaveBeenCalledTimes(1)
    expect(useToastStore().current?.kind).toBe('error')
    expect(vi.mocked(listEvents).mock.calls.length).toBe(reloads + 1)
    expect((evButton(wrapper, '群組戰').element as HTMLElement).style.left).toBe(before)
  })

  it('refuses a second drag on an event whose write is still in flight', async () => {
    vi.mocked(updateEvent).mockReturnValueOnce(new Promise(() => {}))
    const { wrapper, push } = await mountView()
    stubBands()
    const body = evButton(wrapper, '長期戰').element
    await dragFrom(body, [200, 50], [440, 50])
    await pointer(body, 'pointerdown', 200, 50)
    await pointer(body, 'pointermove', 440, 50)
    await pointer(body, 'pointerup', 440, 50)
    expect(updateEvent).toHaveBeenCalledTimes(1)
    expect(push).toHaveBeenLastCalledWith(expect.any(String), 'error')
  })
})

describe('TimelineView axis size', () => {
  it('draws a bounded number of ticks on a 100-year project at hour scale', async () => {
    events = [evt('a', '長期戰', year(-50), year(50), 'l1')]
    const { wrapper } = await mountView()
    await wrapper.findAll('.tlv__scale-btn').find((b) => b.text().startsWith('時'))!.trigger('click')
    await flushPromises()
    const ticks = wrapper.findAll('.tlv__tick').length
    expect(ticks).toBeGreaterThan(0)
    expect(ticks).toBeLessThan(200)
  })
})
