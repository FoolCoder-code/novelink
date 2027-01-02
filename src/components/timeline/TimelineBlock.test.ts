import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import type { EffectiveEvent, EventDate, Lane } from '@/api/timeline'
import type { Ruleset } from '@/db/calendar'
import { emptyDraft, type EventDraft } from '@/timeline/draft'
import { useSessionStore } from '@/stores/session'
import { useSettingsStore } from '@/stores/settings'
import { useEventLinksStore } from '@/stores/eventLinks'
import { useTimelineLayoutStore } from '@/stores/timelineLayout'
import { pxPerYear } from '@/timeline/scale'
import { GREGORIAN } from '@/timeline/rulesetMath'
import TimelineBlock from './TimelineBlock.vue'
import TimelineLinkLayer from './TimelineLinkLayer.vue'

function ev(id: string, title: string, start: EventDate | null, laneId: string | null): EffectiveEvent {
  const event: EffectiveEvent['event'] = {
    id,
    title,
    rulesetId: null,
    laneId,
    start,
    end: null,
    precision: start ? 'day' : null,
    sceneId: null,
    image: null,
    createdAt: 0,
    updatedAt: 0,
  }
  return { event, source: 'own', overriddenFields: [] }
}

const lane: Lane = { id: 'l1', name: 'Main', sort: 0, shape: 'circle', color: null, origin: 'own', rulesetId: 'gregorian' }
const day: EventDate = { year: 2024, month: 3, day: 5, hour: null }
const LUNAR: Ruleset = {
  id: 'lunar',
  name: 'Lunar',
  hoursPerDay: 24,
  minutesPerHour: 60,
  months: Array.from({ length: 13 }, (_, i) => ({ name: `M${i + 1}`, days: 28 })),
  leap: 'none',
  offsetHours: 0,
}

function mountBlock(props: Partial<InstanceType<typeof TimelineBlock>['$props']> = {}, transitions = false) {
  return mount(TimelineBlock, {
    // Test Utils stubs transitions unless a test asks for the real ones.
    global: { stubs: { transition: !transitions } },
    props: {
      events: [ev('a', 'Dated', day, 'l1'), ev('b', 'Loose', null, null)],
      lanes: [lane],
      hiddenLanes: [],
      timeline: true,
      selectedId: null,
      hasSelection: false,
      neighbors: { previous: null, next: null },
      scale: 'year',
      zoom: 1,
      viewStart: null,
      sort: 'date',
      projectScope: false,
      draft: null,
      editingId: null,
      centreDraft: false,
      scroller: null,
      caption: '2 事件 · 1 未排程',
      spanSave: { waitIfSaving: () => false, formBlocks: () => false, saveIssue: () => null, commitSpan: async () => true },
      ...props,
    },
    attachTo: document.body,
  })
}

describe('TimelineBlock', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('shows dashed start and end guides with their times while a range is hovered', async () => {
    const range = ev('r', '圍城', day, 'l1')
    range.event.end = { year: 2024, month: 4, day: 9, hour: null }
    const wrapper = mountBlock({ events: [range], scale: 'month' })
    expect(wrapper.findAll('.tlg')).toHaveLength(0)
    await wrapper.find('.tlv__ev').trigger('pointerenter')
    expect(wrapper.findAll('.tlg__time').map((g) => g.text())).toEqual(['Y2024-03-05', 'Y2024-04-09'])
    await wrapper.find('.tlv__ev').trigger('pointerleave')
    expect(wrapper.findAll('.tlg')).toHaveLength(0)
    wrapper.unmount()
  })

  describe('folding', () => {
    const far: EventDate = { year: 2400, month: 3, day: 5, hour: null }
    const lane2: Lane = { ...lane, id: 'l2', name: 'Far', sort: 1 }
    async function mountFar(props: Parameters<typeof mountBlock>[0] = {}) {
      const width = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(600)
      const wrapper = mountBlock({ events: [ev('a', 'Near', day, 'l1'), ev('b', 'Far one', far, 'l2')], lanes: [lane, lane2], ...props })
      await nextTick()
      await nextTick()
      width.mockRestore()
      return wrapper
    }
    const foldButton = (w: ReturnType<typeof mountBlock>, name: string) => w.findAll('.tlv__fold').find((b) => b.attributes('aria-label')?.includes(name))!

    it('folds a lane whose events all lie beyond one screen and the set units, and keeps the lane with events in reach open', async () => {
      const wrapper = await mountFar()
      expect(foldButton(wrapper, 'Far').attributes('aria-expanded')).toBe('false')
      expect(foldButton(wrapper, 'Main').attributes('aria-expanded')).toBe('true')
      expect(wrapper.find('.tlv__folded').text()).toBe('已折疊 · 1 個事件 Folded · 1 events')
      expect(wrapper.find('[data-lane-key="l2"]').exists()).toBe(false)
      wrapper.unmount()
    })

    it('lets the user open an auto-folded lane and fold an open one', async () => {
      const wrapper = await mountFar()
      await foldButton(wrapper, 'Far').trigger('click')
      expect(wrapper.find('[data-lane-key="l2"]').exists()).toBe(true)
      await foldButton(wrapper, 'Main').trigger('click')
      expect(wrapper.find('[data-lane-key="l1"]').exists()).toBe(false)
      wrapper.unmount()
    })

    it('keeps a calendar open with its axis when none of its lanes has an event near, folding only the lanes', async () => {
      const wrapper = await mountFar({ events: [ev('b', 'Far one', far, 'l2'), ev('a', 'Near', day, 'l1')].slice(0, 2), calendarName: 'Moon', viewStart: 3000 })
      expect(wrapper.find('.tlv__folded-block').exists()).toBe(false)
      expect(wrapper.find('.tlv__track--axis').exists()).toBe(true)
      expect(wrapper.findAll('.tlv__folded').map((note) => note.text()).length).toBeGreaterThan(0)
      wrapper.unmount()
    })

    it('folds and sizes a lane by the same range: an event past the set units folds it', async () => {
      // Five years in view from 2023; the only event of l1 sits three years past the right edge.
      const past: EventDate = { year: 2031, month: 1, day: 1, hour: null }
      const store = useTimelineLayoutStore()
      store.laneUnits = 1
      const folded = await mountFar({ events: [ev('x', 'X', past, 'l1')], lanes: [lane], viewStart: 2023 })
      expect(folded.find('[data-lane-key="l1"]').exists()).toBe(false)
      folded.unmount()
      store.laneUnits = 4
      const open = await mountFar({ events: [ev('x', 'X', past, 'l1')], lanes: [lane], viewStart: 2023 })
      expect(open.find('[data-lane-key="l1"]').exists()).toBe(true)
      open.unmount()
      store.laneUnits = 1
    })

    it('with nothing selected, the skip buttons bring the nearest event off screen into view and mark it, without selecting it', async () => {
      const mid: EventDate = { year: 2200, month: 1, day: 1, hour: null }
      const wrapper = await mountFar({ events: [ev('a', 'Left', day, 'l1'), ev('b', 'Right', far, 'l2'), ev('m', 'Mid', mid, 'l1')], viewStart: 2150 })
      const buttons = wrapper.findAll('.tlv__nav button')
      const previous = buttons.find((b) => b.attributes('aria-label')?.includes('左側'))!
      expect(buttons.find((b) => b.attributes('aria-label')?.includes('右側'))!.attributes('disabled')).toBeUndefined()
      expect(previous.attributes('disabled')).toBeUndefined()
      await previous.trigger('click')
      expect(wrapper.emitted('select')).toBeUndefined()
      expect(wrapper.emitted('update:viewStart')).toHaveLength(1)
      await wrapper.setProps({ viewStart: wrapper.emitted('update:viewStart')![0]![0] as number })
      expect(wrapper.find('[data-event-id="a"]').classes()).toContain('tlv__ev--found')
      wrapper.unmount()
    })

    it('skips events on a lane locked closed, which shows none of them', async () => {
      localStorage.setItem('novelink.timelineFoldLocks.p1', JSON.stringify({ 'gregorian:l1': 'closed' }))
      useSessionStore().info = { kind: 'project', path: '/p', id: 'p1', name: 'N', groupStatus: null, groupId: null, groupFolder: null }
      const mid: EventDate = { year: 2200, month: 1, day: 1, hour: null }
      const wrapper = await mountFar({ events: [ev('a', 'Left', day, 'l1'), ev('m', 'Mid', mid, 'l2')], viewStart: 2150 })
      const previous = wrapper.findAll('.tlv__nav button').find((b) => b.attributes('aria-label')?.includes('左側'))!
      expect(previous.attributes('disabled')).toBeDefined()
      wrapper.unmount()
      localStorage.clear()
      useSessionStore().info = null
    })

    it('with a selection, the skip buttons select the next event on its lane, so the side panel stays open', async () => {
      const left = ev('a', 'Left', day, 'l1')
      const wrapper = await mountFar({ events: [left, ev('m', 'Mid', far, 'l1')], hasSelection: true, selectedId: 'm', neighbors: { previous: left, next: null } })
      await wrapper.findAll('.tlv__nav button').find((b) => b.attributes('aria-label')?.includes('上一個'))!.trigger('click')
      expect(wrapper.emitted('select')!.map((e) => (e[0] as EffectiveEvent).event.id)).toEqual(['a'])
      wrapper.unmount()
    })

    it('opens every folded lane while an unscheduled chip is dragged, so each is a drop target', async () => {
      const wrapper = await mountFar({ events: [ev('a', 'Near', day, 'l1'), ev('b', 'Far one', far, 'l2'), ev('u', 'Loose', null, null)] })
      expect(wrapper.find('[data-lane-key="l2"]').exists()).toBe(false)
      const chip = wrapper.find('.tlv__tray-list button')
      const fire = (type: string, x: number) => chip.element.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: 0, button: 0 }))
      ;(chip.element as HTMLElement).setPointerCapture = () => {}
      fire('pointerdown', 0)
      fire('pointermove', 60)
      await nextTick()
      expect(wrapper.find('[data-lane-key="l2"]').exists()).toBe(true)
      wrapper.unmount()
    })

    it('sizes a lane by the rows its events in reach need, not by the rows it has far away', async () => {
      const events = [ev('a', 'Near', day, 'l1'), ev('x', 'X', far, 'l1'), ev('y', 'Y', far, 'l1'), ev('z', 'Z', far, 'l1')]
      // The three far events are the densest place, so the view is put at the near one on purpose.
      const wrapper = await mountFar({ events, lanes: [lane], viewStart: 2023 })
      expect(wrapper.find('[data-lane-key="l1"]').attributes('style')).toContain('height: 46px')
      wrapper.unmount()
    })

    it('makes room for events within the set units past the view, and only those', async () => {
      // Five years in view from 2023; three stacked events a year past its right edge.
      const past: EventDate = { year: 2029, month: 1, day: 1, hour: null }
      const events = [ev('a', 'Near', day, 'l1'), ev('x', 'X', past, 'l1'), ev('y', 'Y', past, 'l1'), ev('z', 'Z', past, 'l1')]
      const store = useTimelineLayoutStore()
      // Three events on one day would merge at this scale; this is about rows, so merging is off.
      store.grouping = 'off'
      store.laneUnits = 1
      const wide = await mountFar({ events, lanes: [lane], viewStart: 2023 })
      expect(wide.find('[data-lane-key="l1"]').attributes('style')).toContain('height: 122px')
      wide.unmount()
      store.laneUnits = 0
      const tight = await mountFar({ events, lanes: [lane], viewStart: 2023 })
      expect(tight.find('[data-lane-key="l1"]').attributes('style')).toContain('height: 46px')
      tight.unmount()
      store.grouping = 'beam'
    })

    it('keeps the lane of the selected event open', async () => {
      const wrapper = await mountFar({ selectedId: 'b', hasSelection: true })
      expect(wrapper.find('[data-lane-key="l2"]').exists()).toBe(true)
      wrapper.unmount()
    })
  })

  it('moves the title of a bar that starts left of the view in to the view\'s edge', async () => {
    const width = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(600)
    const long = ev('r', '長年的修堤', { year: 2020, month: null, day: null, hour: null }, 'l1')
    long.event.end = { year: 2030, month: null, day: null, hour: null }
    const wrapper = mountBlock({ events: [long], viewStart: 2024 })
    await nextTick()
    await nextTick()
    width.mockRestore()
    expect(parseFloat((wrapper.find('.tlv__ev').element as HTMLElement).style.paddingLeft)).toBeCloseTo(4 * 120 + 10)
    await wrapper.setProps({ viewStart: 2019 })
    expect((wrapper.find('.tlv__ev').element as HTMLElement).style.paddingLeft).toBe('')
    wrapper.unmount()
  })

  it('moves the name of a range too short to hold it into a framed tag beside the core', () => {
    const range = ev('r', '一個很長很長的事件名稱', day, 'l1')
    range.event.end = { year: 2024, month: 3, day: 15, hour: null }
    const wrapper = mountBlock({ events: [range], scale: 'month' })
    const chip = wrapper.find('.tlv__ev')
    expect(chip.classes()).toContain('tlv__ev--tagged')
    expect(chip.find('.tlv__tag .tlv__text').text()).toBe('一個很長很長的事件名稱')
    expect(chip.findAll('.tlv__handle')).toHaveLength(2)
    wrapper.unmount()
  })

  it('draws every name in a card, the time a rail under it, in the card design', () => {
    useTimelineLayoutStore().eventDesign = 'card'
    const range = ev('r', '一個很長很長的事件名稱', day, 'l1')
    range.event.end = { year: 2024, month: 3, day: 15, hour: null }
    const wrapper = mountBlock({ events: [range], scale: 'month' })
    const chip = wrapper.find('.tlv__ev')
    expect(chip.classes()).toContain('tlv__ev--card')
    expect(chip.find('.tlv__tag').exists()).toBe(false)
    expect(chip.find('.tlv__text').text()).toBe('一個很長很長的事件名稱')
    const style = (chip.element as HTMLElement).style
    // The card is as wide as its name; the rail is the event's own width.
    expect(parseFloat(style.width)).toBeGreaterThan(parseFloat(style.getPropertyValue('--rail')))
    expect(chip.find('.tlv__rail').exists()).toBe(true)
    wrapper.unmount()
    useTimelineLayoutStore().eventDesign = 'core'
  })

  it('leaves a name with no room to the tooltip when packed by time', async () => {
    useTimelineLayoutStore().crowding = 'time'
    const a = ev('a', '第一個名字很長的事件', day, 'l1')
    a.event.end = { year: 2024, month: 3, day: 5, hour: null }
    const b = ev('b', 'B', { year: 2024, month: 3, day: 7, hour: null }, 'l1')
    b.event.end = { year: 2024, month: 3, day: 7, hour: null }
    const wrapper = mountBlock({ events: [a, b], scale: 'month' })
    const first = wrapper.find('[data-event-id="a"]')
    // Both share a row; the first one's name would run into the second, so it moves to the tooltip.
    expect(first.attributes('style')).toContain(wrapper.find('[data-event-id="b"]').attributes('style')!.match(/top: [\d.]+px/)![0])
    expect(first.find('.tlv__tag').exists()).toBe(false)
    expect(first.find('.tlv__sr').text()).toContain('第一個名字很長的事件')
    await first.trigger('pointerenter')
    // Drawn over the whole page, so no lane cuts it off.
    const tip = document.body.querySelector('.tlv__tip')!
    expect(tip.textContent).toContain('第一個名字很長的事件')
    expect(tip.textContent).toContain('1 日')
    expect(wrapper.find('.tlv__tip').exists()).toBe(false)
    wrapper.unmount()
    useTimelineLayoutStore().crowding = 'stack'
  })

  it('opens the tooltip under the date labels of the event lane, so it never covers them', async () => {
    useTimelineLayoutStore().crowding = 'time'
    const a = ev('a', '第一個名字很長的事件', day, 'l1')
    a.event.end = { year: 2024, month: 3, day: 5, hour: null }
    const b = ev('b', 'B', { year: 2024, month: 3, day: 7, hour: null }, 'l1')
    b.event.end = { year: 2024, month: 3, day: 7, hour: null }
    const wrapper = mountBlock({ events: [a, b], scale: 'month' })
    const first = wrapper.find('[data-event-id="a"]')
    ;(first.element as HTMLElement).getBoundingClientRect = () => ({ left: 100, top: 40, right: 110, bottom: 52 }) as DOMRect
    ;(first.element.closest('.tlv__track') as HTMLElement).getBoundingClientRect = () => ({ left: 0, top: 30, right: 800, bottom: 90 }) as DOMRect
    await first.trigger('pointerenter')
    const tip = document.body.querySelector<HTMLElement>('.tlv__tip')!
    expect(tip.style.top).toBe('96px')
    wrapper.unmount()
    useTimelineLayoutStore().crowding = 'stack'
  })

  it('cuts a range reaching far past the view to a margin around it, so the engine never clamps it', () => {
    const long = ev('r', 'Centuries', { year: 1700, month: 1, day: 1, hour: 0 }, 'l1')
    long.event.end = { year: 2300, month: 1, day: 1, hour: 0 }
    const wrapper = mountBlock({ events: [long], scale: 'hour', viewStart: 2024.5 })
    const style = (wrapper.find('[data-event-id="r"]').element as HTMLElement).style
    expect(Math.abs(parseFloat(style.left))).toBeLessThan(1e7)
    expect(parseFloat(style.width)).toBeLessThan(1e7)
    expect(wrapper.find('[data-event-id="r"] .tlv__text').exists()).toBe(true)
    wrapper.unmount()
  })

  it('draws a range shorter than a marker as a thin bar at its true width, with no ends to drag', () => {
    // Starts and ends on 5 March: one whole day.
    const range = ev('r', '一天', day, 'l1')
    range.event.end = { year: 2024, month: 3, day: 5, hour: null }
    const wrapper = mountBlock({ events: [range], scale: 'month' })
    const chip = wrapper.find('.tlv__ev')
    expect(chip.classes()).toContain('tlv__ev--hair')
    expect(chip.classes()).toContain('tlv__ev--solid')
    expect(chip.find('.tlv__mark').exists()).toBe(false)
    expect(chip.find('.tlv__tag .tlv__text').text()).toBe('一天')
    expect(parseFloat((chip.element as HTMLElement).style.width)).toBeCloseTo(pxPerYear('month', GREGORIAN) / 366, 1)
    expect(chip.findAll('.tlv__handle')).toHaveLength(0)
    wrapper.unmount()
  })

  it('draws the arrows row above the tick row in one axis', () => {
    const wrapper = mountBlock()
    expect(wrapper.findAll('.tlv__row--axis .tlv__nav button')).toHaveLength(4)
    expect(wrapper.findAll('.tlv__row--axis .tlv__tick').length).toBeGreaterThan(0)
    wrapper.unmount()
  })

  it('lists the lanes and the no-lane row', () => {
    const wrapper = mountBlock()
    const names = wrapper.findAll('.tlv__row:not(.tlv__row--axis) > .tlv__name').map((n) => n.text())
    expect(names.some((n) => n.includes('Main'))).toBe(true)
    expect(names.some((n) => n.includes('未分軌'))).toBe(true)
    wrapper.unmount()
  })

  it('shows the caption and the unscheduled tray', () => {
    const wrapper = mountBlock()
    expect(wrapper.find('.tlv__caption').text()).toBe('2 事件 · 1 未排程')
    expect(wrapper.find('.tlv__tray .tlv__count').text()).toBe('1')
    wrapper.unmount()
  })

  it('hides the axis and lanes when timeline is off, keeping the tray', () => {
    const wrapper = mountBlock({ timeline: false })
    expect(wrapper.find('.tlv__row--axis').exists()).toBe(false)
    expect(wrapper.find('.tlv__tray').exists()).toBe(true)
    wrapper.unmount()
  })

  it('emits select when a scheduled event is clicked', async () => {
    const wrapper = mountBlock()
    await wrapper.find('button.tlv__ev').trigger('click')
    expect(wrapper.emitted('select')?.[0]?.[0]).toMatchObject({ event: { id: 'a' } })
    wrapper.unmount()
  })

  it('shows the calendar name above the axis only when one is given', () => {
    expect(mountBlock().find('.tlv__calendar').exists()).toBe(false)
    const wrapper = mountBlock({ calendarName: 'Lunar' })
    expect(wrapper.find('.tlv__calendar').text()).toBe('Lunar')
    wrapper.unmount()
  })

  it('draws the draft ghost only in the block of its calendar', () => {
    const draft = { ...emptyDraft('l1', 'lunar'), title: 'Draft', start: { year: 2024, month: 3, day: 5, hour: null }, precision: 'day' as const }
    const own = mountBlock({ draft, ruleset: LUNAR })
    expect(own.find('.tlv__draft').exists()).toBe(true)
    own.unmount()
    const other = mountBlock({ draft, ruleset: GREGORIAN })
    expect(other.find('.tlv__draft').exists()).toBe(false)
    other.unmount()
  })

  it('grows a lane to fit the draft row it packs onto', () => {
    const draft = { ...emptyDraft('l1', 'gregorian'), title: 'Draft', start: day, precision: 'day' as const }
    const wrapper = mountBlock({ draft })
    expect(wrapper.find('.tlv__track[data-lane-key="l1"]').attributes('style')).toContain('height: 84px')
    wrapper.unmount()
  })

  describe('row pitch', () => {
    const later: EventDate = { year: 2025, month: 3, day: 5, hour: null }
    const range = (id: string): EffectiveEvent => {
      const item = ev(id, id, day, 'l1')
      return { ...item, event: { ...item.event, end: later } }
    }
    const threeRanges = [range('a'), range('b'), range('c')]
    const draftAt = (start: EventDate): EventDraft => ({ ...emptyDraft('l1', 'gregorian'), title: 'Draft', start, precision: 'day' })

    it('makes a full lane only as tall as its rows at the chosen pitch', () => {
      useTimelineLayoutStore().setRowGap(2)
      const wrapper = mountBlock({ events: threeRanges })
      expect(wrapper.find('.tlv__track[data-lane-key="l1"]').attributes('style')).toContain('height: 98px')
      wrapper.unmount()
    })

    it('sizes the empty unassigned rail at the pitch, as an empty lane is', () => {
      useTimelineLayoutStore().setRowGap(2)
      const wrapper = mountBlock({ events: threeRanges })
      expect(wrapper.find('.tlv__track[data-lane-key="__none"]').attributes('style')).toContain('height: 38px')
      wrapper.unmount()
    })

    it('keeps the unassigned rail at the pitch while a draft is open on the lane', () => {
      useTimelineLayoutStore().setRowGap(2)
      const wrapper = mountBlock({ events: threeRanges, draft: draftAt(day) })
      expect(wrapper.find('.tlv__track[data-lane-key="__none"]').attributes('style')).toContain('height: 38px')
      wrapper.unmount()
    })

    it('packs a draft onto the first free row and grows the lane by that row only', () => {
      useTimelineLayoutStore().setRowGap(2)
      const wrapper = mountBlock({ events: threeRanges, draft: draftAt(day) })
      expect(wrapper.find('.tlv__track[data-lane-key="l1"]').attributes('style')).toContain('height: 128px')
      expect(wrapper.find('.tlv__draft').attributes('style')).toContain('top: 95px')
      wrapper.unmount()
    })

    it('keeps the lane height when the draft fits a free row', () => {
      useTimelineLayoutStore().setRowGap(2)
      const free = { ...draftAt({ year: 2030, month: 3, day: 5, hour: null }), end: { year: 2031, month: 3, day: 5, hour: null } }
      const wrapper = mountBlock({ events: threeRanges, draft: free })
      expect(wrapper.find('.tlv__track[data-lane-key="l1"]').attributes('style')).toContain('height: 98px')
      expect(wrapper.find('.tlv__draft').attributes('style')).toContain('top: 5px')
      wrapper.unmount()
    })
    it('puts a short draft name in a tag beside its core, as a saved event does, and a long one inside', () => {
      const short = mountBlock({ events: [], draft: draftAt(day) })
      expect(short.find('.tlv__draft .tlv__tag').text()).toBe(short.find('.tlv__draft-title').text())
      short.unmount()
      const long = { ...draftAt({ year: 2030, month: 3, day: 5, hour: null }), end: { year: 2034, month: 3, day: 5, hour: null } }
      const wide = mountBlock({ events: [], draft: long })
      expect(wide.find('.tlv__draft .tlv__tag').exists()).toBe(false)
      expect(wide.find('.tlv__draft-title').exists()).toBe(true)
      wide.unmount()
    })
  })

  describe('drag preview', () => {
    beforeEach(() => {
      HTMLElement.prototype.setPointerCapture = vi.fn()
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, right: 5000, top: 0, bottom: 5000, x: 0, y: 0, width: 5000, height: 5000, toJSON: () => ({}) } as DOMRect)
    })
    afterEach(() => vi.restoreAllMocks())

    it('keeps the preview of a moved event one row tall, on the row the event holds', async () => {
      useTimelineLayoutStore().setRowGap(2)
      const end: EventDate = { year: 2025, month: 3, day: 5, hour: null }
      const range = (id: string): EffectiveEvent => ({ ...ev(id, id, day, 'l1'), event: { ...ev(id, id, day, 'l1').event, end } })
      const wrapper = mountBlock({ events: [range('a'), range('b'), range('c')] })
      const chip = wrapper.find('[data-event-id="b"]').element
      chip.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 100, clientY: 10 }))
      chip.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, cancelable: true, button: 0, clientX: 140, clientY: 10 }))
      await nextTick()
      expect(wrapper.find('.tlv__ghost--move').attributes('style')).toContain('top: 35px')
      wrapper.unmount()
    })
  })

  describe('draft ghost drag', () => {
    const YEAR_PX = pxPerYear('year', GREGORIAN)
    const at = (year: number, month: number | null = null): EventDate => ({ year, month, day: null, hour: null })
    const draftWith = (start: EventDate, end: EventDate | null, rulesetId = 'gregorian'): EventDraft => ({
      ...emptyDraft('l1', rulesetId),
      title: 'Draft',
      start: { ...start, day: 5, hour: null, month: start.month ?? 3 },
      end: end ? { ...end, day: 5, hour: null, month: end.month ?? 9 } : { year: null, month: null, day: null, hour: null },
      precision: 'day',
    })

    beforeEach(() => {
      HTMLElement.prototype.setPointerCapture = vi.fn()
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, right: 5000, top: 0, bottom: 5000, x: 0, y: 0, width: 5000, height: 5000, toJSON: () => ({}) } as DOMRect)
    })
    afterEach(() => vi.restoreAllMocks())

    /** jsdom has no PointerEvent, so the pointer types go out as mouse events the handlers read the same way. */
    function fire(el: Element, type: string, x: number) {
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: 10 }))
    }

    function drag(wrapper: ReturnType<typeof mountBlock>, selector: string, dx: number) {
      const target = wrapper.find(selector).element
      fire(target, 'pointerdown', 100)
      fire(wrapper.find('.tlv__draft').element, 'pointermove', 100 + dx)
      fire(target, 'pointerup', 100 + dx)
    }

    it('takes the no-selection state for a create or ghost gesture, and clears it when the gesture ends', async () => {
      const removeAllRanges = vi.fn()
      vi.spyOn(window, 'getSelection').mockReturnValue({ removeAllRanges } as unknown as Selection)
      const draft = draftWith(at(2024, 3), at(2024, 9))
      const wrapper = mountBlock({ draft })
      expect(wrapper.classes()).not.toContain('tlv--dragging')

      const track = wrapper.find('[data-lane-key="l1"]').element
      fire(track, 'pointerdown', 300)
      await nextTick()
      expect(wrapper.classes()).toContain('tlv--dragging')
      expect(removeAllRanges).toHaveBeenCalled()
      fire(track, 'pointerup', 300)
      await nextTick()
      expect(wrapper.classes()).not.toContain('tlv--dragging')

      fire(wrapper.find('.tlv__draft').element, 'pointerdown', 100)
      await nextTick()
      expect(wrapper.classes()).toContain('tlv--dragging')
      fire(wrapper.find('.tlv__draft').element, 'pointerup', 100)
      await nextTick()
      expect(wrapper.classes()).not.toContain('tlv--dragging')
      wrapper.unmount()
    })

    it('moves the draft dates on the body drag, keeping the length', async () => {
      const draft = draftWith(at(2024), at(2024, 9))
      const wrapper = mountBlock({ draft, editingId: 'a' })
      drag(wrapper, '.tlv__draft', YEAR_PX)
      await nextTick()
      expect(draft.start).toMatchObject({ year: 2025, month: 3 })
      expect(draft.end).toMatchObject({ year: 2025, month: 9 })
      wrapper.unmount()
    })

    it('changes the end on an end-edge drag and marks the body while resizing', async () => {
      const draft = draftWith(at(2024, 3), at(2024, 9))
      const wrapper = mountBlock({ draft })
      drag(wrapper, '.tlv__draft .tlv__handle--end', YEAR_PX)
      expect(document.body.classList.contains('tlv-resizing')).toBe(false)
      await nextTick()
      // Through 5 September stops on the 6th; a year on, the edge snaps to 1 September, so the end is 31 August.
      expect(draft.end).toMatchObject({ year: 2025, month: 8, day: 31 })
      expect(draft.start).toMatchObject({ year: 2024, month: 3 })
      wrapper.unmount()
    })

    it('moves the end to the start when the start edge passes it', async () => {
      const draft = draftWith(at(2024, 3), at(2024, 9))
      const wrapper = mountBlock({ draft })
      drag(wrapper, '.tlv__draft .tlv__handle--start', 2 * YEAR_PX)
      await nextTick()
      expect(draft.start).toMatchObject({ year: 2026, month: 3 })
      expect(draft.end).toMatchObject({ year: 2026, month: 3 })
      wrapper.unmount()
    })

    it('clamps an end dragged before the start to the start', async () => {
      const draft = draftWith(at(2024, 3), at(2024, 9))
      const wrapper = mountBlock({ draft })
      drag(wrapper, '.tlv__draft .tlv__handle--end', -2 * YEAR_PX)
      await nextTick()
      expect(draft.end).toMatchObject({ year: 2024, month: 3 })
      wrapper.unmount()
    })

    it('drags the draft on a custom calendar block and keeps the dates on that calendar', async () => {
      const lunarLane: Lane = { ...lane, rulesetId: 'lunar' }
      const draft = draftWith(at(2024, 3), null, 'lunar')
      const wrapper = mountBlock({ draft, lanes: [lunarLane], ruleset: LUNAR })
      drag(wrapper, '.tlv__draft', pxPerYear('year', LUNAR))
      await nextTick()
      expect(draft.start.year).toBe(2025)
      expect(draft.start.month).toBeGreaterThanOrEqual(1)
      expect(draft.start.month).toBeLessThanOrEqual(LUNAR.months.length)
      expect(wrapper.find('.tlv__draft').exists()).toBe(true)
      wrapper.unmount()
    })
  })

  it('moves an event to a lane of another block by keyboard, for the write to refuse', async () => {
    const commitSpan = vi.fn(async () => true)
    const otherLane: Lane = { ...lane, id: 'l2', rulesetId: 'lunar' }
    const wrapper = mountBlock({ allLanes: [lane, otherLane], lanes: [lane], spanSave: { waitIfSaving: () => false, formBlocks: () => false, saveIssue: () => null, commitSpan } })
    await wrapper.find('button.tlv__ev').trigger('keydown', { key: 'ArrowDown', altKey: true })
    expect(commitSpan).toHaveBeenCalledWith('a', expect.anything(), 'l2', expect.anything())
    wrapper.unmount()
  })

  it('has no to-edge arrows, only the one-step and same-lane ones', () => {
    const wrapper = mountBlock({ events: [ev('a', 'Dated', day, 'l1')] })
    const names = wrapper.findAll('.tlv__row--axis .tlv__nav button').map((b) => b.attributes('aria-label'))
    expect(names.some((name) => name?.startsWith('捲到'))).toBe(false)
    wrapper.unmount()
  })

  it('says the same-lane arrows need an event of this calendar when the selection is elsewhere', () => {
    const wrapper = mountBlock({ hasSelection: true, selectedId: 'elsewhere' })
    const previous = wrapper.findAll('button').find((b) => b.attributes('aria-label')?.startsWith('上一個同軌事件'))!
    expect(previous.attributes('disabled')).toBeDefined()
    expect(previous.attributes('title')).toContain('此曆法')
    wrapper.unmount()
  })

  it('steps back from year 0 on a block with no events', async () => {
    const wrapper = mountBlock({ events: [], viewStart: 50 })
    await wrapper.findAll('button').find((b) => b.attributes('aria-label')?.startsWith('往前 1 年'))!.trigger('click')
    expect(wrapper.emitted('update:viewStart')?.at(-1)?.[0]).toBe(49)
    wrapper.unmount()
  })

  it('emits update:viewStart when the forward arrow is clicked', async () => {
    const wrapper = mountBlock()
    await wrapper.findAll('button').find((b) => b.attributes('aria-label')?.startsWith('往後 1 年'))!.trigger('click')
    expect(wrapper.emitted('update:viewStart')?.[0]?.[0]).toEqual(expect.any(Number))
    wrapper.unmount()
  })

  describe('motion', () => {
    /** Where the tick of a year sits on screen: its place on the track plus the track's shift. */
    const yearAt = (w: ReturnType<typeof mountBlock>, year: number) => {
      const axis = w.find('.tlv__track--axis').element as HTMLElement
      const tick = w.findAll('.tlv__tick').find((t) => t.text() === `Y${year}`)!.element as HTMLElement
      return parseFloat(tick.style.left) + parseFloat(/translateX\((-?[\d.]+)px\)/.exec(axis.style.transform)![1]!)
    }
    async function mountWide(props: Parameters<typeof mountBlock>[0] = {}, transitions = false) {
      const width = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(600)
      const wrapper = mountBlock({ viewStart: 2024, ...props }, transitions)
      await nextTick()
      await nextTick()
      width.mockRestore()
      return wrapper
    }
    afterEach(() => vi.useRealTimers())

    it('slides from where the view was to where it is now, and settles there', async () => {
      vi.useFakeTimers()
      const wrapper = await mountWide()
      const before = yearAt(wrapper, 2026)
      await wrapper.setProps({ viewStart: 2025 })
      expect(yearAt(wrapper, 2026)).toBeCloseTo(before)
      vi.advanceTimersByTime(400)
      await nextTick()
      expect(yearAt(wrapper, 2026)).toBeCloseTo(before - 120)
      wrapper.unmount()
    })

    it('starts a long jump only a quarter view away, and moves at once with motion off', async () => {
      vi.useFakeTimers()
      const wrapper = await mountWide()
      const home = yearAt(wrapper, 2026)
      await wrapper.setProps({ viewStart: 2034 })
      vi.advanceTimersByTime(400)
      await nextTick()
      await wrapper.setProps({ viewStart: 2024 })
      // Ten years back would start 1200px away; the slide starts at most 150px (a quarter of 600) away.
      expect(yearAt(wrapper, 2026)).toBeCloseTo(home - 150)
      vi.advanceTimersByTime(400)
      await nextTick()
      expect(yearAt(wrapper, 2026)).toBeCloseTo(home)
      useSettingsStore().timelineMotion = false
      await wrapper.setProps({ viewStart: 2025 })
      expect(yearAt(wrapper, 2026)).toBeCloseTo(home - 120)
      wrapper.unmount()
    })

    it('folds and unfolds a lane in height, unless motion is off', async () => {
      const animate = vi.fn(() => ({ onfinish: null, oncancel: null }))
      Object.defineProperty(Element.prototype, 'animate', { value: animate, configurable: true })
      try {
        const wrapper = await mountWide({}, true)
        await wrapper.find('.tlv__row:not(.tlv__row--axis) .tlv__fold').trigger('click')
        expect(animate).toHaveBeenCalledWith(
          [{ height: expect.any(String), opacity: 1 }, { height: '0px', opacity: 0 }],
          expect.objectContaining({ duration: 220 }),
        )
        animate.mockClear()
        useSettingsStore().timelineMotion = false
        await wrapper.find('.tlv__row:not(.tlv__row--axis) .tlv__fold').trigger('click')
        expect(animate).not.toHaveBeenCalled()
        wrapper.unmount()
      } finally {
        delete (Element.prototype as { animate?: unknown }).animate
      }
    })
  })

  describe('fold locks', () => {
    const laneFold = (w: ReturnType<typeof mountBlock>) => w.find('.tlv__row:not(.tlv__row--axis) .tlv__fold')
    beforeEach(() => {
      localStorage.clear()
      useSessionStore().info = { kind: 'project', path: '/p', id: 'p1', name: 'N', groupStatus: null, groupId: null, groupFolder: null }
    })

    it('locks the state a lane shows on a middle click, keeps it over a scale change, and unlocks on the next', async () => {
      const wrapper = mountBlock()
      await laneFold(wrapper).trigger('mousedown', { button: 1 })
      expect(laneFold(wrapper).find('.tlv__lock').exists()).toBe(true)
      expect(laneFold(wrapper).find('.tlv__chev').exists()).toBe(false)
      expect(laneFold(wrapper).attributes('aria-label')).toContain('已鎖定')
      expect(JSON.parse(localStorage.getItem('novelink.timelineFoldLocks.p1')!)).toEqual({ 'gregorian:l1': 'open' })
      // A click that follows the middle press at once is not a fold.
      await laneFold(wrapper).trigger('click')
      expect(laneFold(wrapper).attributes('aria-expanded')).toBe('true')
      await wrapper.setProps({ scale: 'month' })
      expect(laneFold(wrapper).attributes('aria-expanded')).toBe('true')
      await laneFold(wrapper).trigger('mousedown', { button: 1 })
      expect(laneFold(wrapper).find('.tlv__lock').exists()).toBe(false)
      expect(JSON.parse(localStorage.getItem('novelink.timelineFoldLocks.p1')!)).toEqual({})
      wrapper.unmount()
    })

    it('picks a state from the right-click menu, marking the current one', async () => {
      const wrapper = mountBlock()
      await laneFold(wrapper).trigger('contextmenu', { clientX: 20, clientY: 30 })
      const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')]
      expect(items().map((i) => [i.textContent?.trim(), i.getAttribute('aria-checked')])).toEqual([
        ['自動折疊', 'true'],
        ['保持展開', 'false'],
        ['保持折疊', 'false'],
      ])
      items()[2]!.click()
      await nextTick()
      expect(laneFold(wrapper).attributes('aria-expanded')).toBe('false')
      // A locked lane stays folded over a click on another control and over a remount.
      wrapper.unmount()
      const again = mountBlock()
      expect(laneFold(again).attributes('aria-expanded')).toBe('false')
      again.unmount()
    })

    it('turns a locked lane the other way on a click and keeps it locked there', async () => {
      const wrapper = mountBlock()
      await laneFold(wrapper).trigger('contextmenu', { clientX: 20, clientY: 30 })
      document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')[1]!.click()
      await nextTick()
      await laneFold(wrapper).trigger('click')
      expect(laneFold(wrapper).attributes('aria-expanded')).toBe('false')
      expect(JSON.parse(localStorage.getItem('novelink.timelineFoldLocks.p1')!)).toEqual({ 'gregorian:l1': 'closed' })
      // Back to automatic, the lane shows its automatic state again.
      await laneFold(wrapper).trigger('contextmenu', { clientX: 20, clientY: 30 })
      document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')[0]!.click()
      await nextTick()
      expect(laneFold(wrapper).attributes('aria-expanded')).toBe('true')
      wrapper.unmount()
    })

    it('opens the menu on a folded calendar and keeps the calendar open once chosen', async () => {
      const wrapper = mountBlock({ calendarName: 'Lunar' })
      await wrapper.find('.tlv__head-name .tlv__fold').trigger('click')
      const folded = wrapper.find('.tlv__folded-block .tlv__fold')
      await folded.trigger('contextmenu', { clientX: 20, clientY: 30 })
      const items = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')]
      expect(items).toHaveLength(3)
      items[1]!.click()
      await nextTick()
      expect(wrapper.find('.tlv__folded-block').exists()).toBe(false)
      expect(wrapper.find('.tlv__head-name .tlv__fold .tlv__lock').exists()).toBe(true)
      // A middle press on the open calendar's button unlocks it.
      await wrapper.find('.tlv__head-name .tlv__fold').trigger('mousedown', { button: 1 })
      expect(wrapper.find('.tlv__head-name .tlv__fold .tlv__lock').exists()).toBe(false)
      expect(JSON.parse(localStorage.getItem('novelink.timelineFoldLocks.p1')!)).toEqual({})
      wrapper.unmount()
    })
  })

  describe('shift and wheel', () => {
    it('pans the view sideways by the wheel distance, and leaves a plain wheel to scroll', async () => {
      const wrapper = mountBlock({ viewStart: 2024 })
      const scroll = wrapper.find('.tlv__scroll')
      const px = pxPerYear('year', GREGORIAN)
      const plain = new WheelEvent('wheel', { deltaY: 100, cancelable: true, bubbles: true })
      scroll.element.dispatchEvent(plain)
      expect(plain.defaultPrevented).toBe(false)
      const shifted = new WheelEvent('wheel', { deltaY: px, shiftKey: true, cancelable: true, bubbles: true })
      scroll.element.dispatchEvent(shifted)
      expect(shifted.defaultPrevented).toBe(true)
      const sideways = new WheelEvent('wheel', { deltaX: -px, shiftKey: true, cancelable: true, bubbles: true })
      scroll.element.dispatchEvent(sideways)
      expect(wrapper.emitted('update:viewStart')!.map((e) => e[0])).toEqual([2025, 2023])
      wrapper.unmount()
    })
  })

  describe('keyboard step motion', () => {
    const range = (end: EventDate): EffectiveEvent => {
      const item = ev('r', 'Range', day, 'l1')
      return { ...item, event: { ...item.event, end } }
    }
    const moved = (span: { start: EventDate; end: EventDate | null }): EffectiveEvent => {
      const item = range(span.end!)
      return { ...item, event: { ...item.event, start: span.start, end: span.end } }
    }
    function setup() {
      let saved: { start: EventDate; end: EventDate | null } | null = null
      const commitSpan = vi.fn(async (_id: string, span: { start: EventDate; end: EventDate | null }) => ((saved = span), true))
      const wrapper = mountBlock({ events: [range({ year: 2024, month: 4, day: 5, hour: null })], scale: 'month', viewStart: 2024, spanSave: { waitIfSaving: () => false, formBlocks: () => false, saveIssue: () => null, commitSpan } })
      return { wrapper, commitSpan, saved: () => saved! }
    }
    const frames: FrameRequestCallback[] = []
    beforeEach(() => {
      frames.length = 0
      vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
      vi.stubGlobal('cancelAnimationFrame', () => {})
    })
    afterEach(() => vi.unstubAllGlobals())
    const left = (w: ReturnType<typeof mountBlock>) => parseFloat((w.find('[data-event-id="r"]').element as HTMLElement).style.left)

    it('eases a moved event from where it was to its new place, and marks the edge with the step', async () => {
      const { wrapper, saved } = setup()
      const before = left(wrapper)
      await wrapper.find('[data-event-id="r"]').trigger('keydown', { key: 'ArrowRight', altKey: true })
      await flushPromises()
      await wrapper.setProps({ events: [moved(saved())] })
      // The first frame after the save still draws it where it was.
      expect(left(wrapper)).toBeCloseTo(before, 6)
      expect(wrapper.find('.tlv__delta').text()).toContain('+1 個月')
      const t0 = performance.now()
      frames.shift()!(t0 + 100)
      await nextTick()
      const mid = left(wrapper)
      frames.shift()!(t0 + 1000)
      await nextTick()
      const after = left(wrapper)
      expect(mid).toBeGreaterThan(before)
      expect(mid).toBeLessThan(after)
      wrapper.unmount()
    })

    it('moves at once with motion off, and still marks the change', async () => {
      useSettingsStore().timelineMotion = false
      const { wrapper, saved } = setup()
      const before = left(wrapper)
      const width = parseFloat((wrapper.find('[data-event-id="r"]').element as HTMLElement).style.width)
      await wrapper.find('[data-event-id="r"]').trigger('keydown', { key: 'ArrowRight', altKey: true, shiftKey: true })
      await flushPromises()
      await wrapper.setProps({ events: [moved(saved())] })
      expect(left(wrapper)).toBeCloseTo(before, 6)
      expect(parseFloat((wrapper.find('[data-event-id="r"]').element as HTMLElement).style.width)).toBeGreaterThan(width)
      expect(frames).toHaveLength(0)
      expect(wrapper.find('.tlv__delta').classes()).toContain('tlv__delta--end')
      expect(wrapper.find('.tlv__delta').text()).toContain('+1 個月')
      wrapper.unmount()
    })
  })

  describe('link focus', () => {
    it('fades the events a selected event does not link to, and nothing when it has no links', async () => {
      const store = useEventLinksStore()
      const events = [ev('a', 'A', { year: 2024, month: 1, day: 1, hour: null }, 'l1'), ev('b', 'B', { year: 2025, month: 1, day: 1, hour: null }, 'l1'), ev('c', 'C', { year: 2026, month: 1, day: 1, hour: null }, 'l1')]
      const fadedIds = (w: ReturnType<typeof mountBlock>) => w.findAll('.tlv__ev--faded').map((e) => e.attributes('data-event-id'))
      const lone = mountBlock({ events, selectedId: 'a', hasSelection: true })
      expect(fadedIds(lone)).toEqual([])
      lone.unmount()
      store.links = [{ id: 'k', aEntryId: 'a', aSide: 'end', bEntryId: 'b', bSide: 'start' }]
      const linked = mountBlock({ events, selectedId: 'a', hasSelection: true })
      expect(fadedIds(linked)).toEqual(['c'])
      linked.unmount()
      store.links = []
    })

    it('draws the project\'s links without a links prop, and only the given ones with it', () => {
      const store = useEventLinksStore()
      const events = [ev('a', 'A', { year: 2024, month: 1, day: 1, hour: null }, 'l1'), ev('b', 'B', { year: 2025, month: 1, day: 1, hour: null }, 'l1'), ev('c', 'C', { year: 2026, month: 1, day: 1, hour: null }, 'l1')]
      const fadedIds = (w: ReturnType<typeof mountBlock>) => w.findAll('.tlv__ev--faded').map((e) => e.attributes('data-event-id'))
      const saved = [{ id: 'k', aEntryId: 'a', aSide: 'end' as const, bEntryId: 'b', bSide: 'start' as const }]
      const given = [{ id: 'g', aEntryId: 'a', aSide: 'end' as const, bEntryId: 'c', bSide: 'start' as const }]
      store.links = saved
      const page = mountBlock({ events, selectedId: 'a', hasSelection: true })
      expect(page.findComponent(TimelineLinkLayer).props('links')).toEqual(saved)
      expect(fadedIds(page)).toEqual(['c'])
      page.unmount()
      const preview = mountBlock({ events, selectedId: 'a', hasSelection: true, links: given })
      expect(preview.findComponent(TimelineLinkLayer).props('links')).toEqual(given)
      expect(fadedIds(preview)).toEqual(['b'])
      preview.unmount()
      expect(store.links).toEqual(saved)
      store.links = []
    })
  })

  describe('core fill', () => {
    it('marks the block with the chosen short-core fill and the deeper tint', async () => {
      const store = useTimelineLayoutStore()
      const wrapper = mountBlock({})
      expect(wrapper.classes()).toContain('tlv--fill-ends')
      expect(wrapper.classes()).not.toContain('tlv--deep')
      store.coreFill = 'solid'
      store.deepTint = true
      await nextTick()
      expect(wrapper.classes()).toEqual(expect.arrayContaining(['tlv--fill-solid', 'tlv--deep']))
      wrapper.unmount()
      store.coreFill = 'ends'
      store.deepTint = false
    })
  })

  describe('merged short events', () => {
    const shortRun = (count: number) =>
      Array.from({ length: count }, (_, i) => {
        const item = ev(`s${i}`, `短${i}`, { year: 2024, month: 3, day: 2 + i * 3, hour: null }, 'l1')
        return { ...item, event: { ...item.event, end: item.event.start } }
      })

    it('draws a run of day events at year scale as one I-beam with a count, at the top of the lane', () => {
      const wrapper = mountBlock({ events: shortRun(5), scale: 'year' })
      const group = wrapper.find('.tlv__group')
      expect(group.classes()).toContain('tlv__group--beam')
      expect(group.find('.tlv__beam').exists()).toBe(true)
      expect(group.find('.tlv__group-count').text()).toContain('5 個事件')
      expect(wrapper.findAll('.tlv__ev')).toHaveLength(0)
      wrapper.unmount()
    })

    it('draws a count chip in the chip look', () => {
      useTimelineLayoutStore().grouping = 'chip'
      const wrapper = mountBlock({ events: shortRun(5), scale: 'year' })
      expect(wrapper.find('.tlv__group').classes()).toContain('tlv__group--chip')
      expect(wrapper.find('.tlv__group').text()).toContain('5 個事件')
      wrapper.unmount()
      useTimelineLayoutStore().grouping = 'beam'
    })

    it('takes a press on the group as its own, so it never starts a new event on the track', async () => {
      const wrapper = mountBlock({ events: shortRun(5), scale: 'year' })
      const group = wrapper.find('.tlv__group')
      group.element.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 10 }))
      group.element.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 10 }))
      await group.trigger('click')
      await nextTick()
      expect(wrapper.emitted('create')).toBeUndefined()
      expect(wrapper.emitted('update:scale')![0]).toEqual(['day'])
      wrapper.unmount()
    })

    it('zooms in to the scale of its events, from its first one, on a click', async () => {
      const wrapper = mountBlock({ events: shortRun(5), scale: 'year' })
      await wrapper.find('.tlv__group').trigger('click')
      await nextTick()
      expect(wrapper.emitted('update:scale')![0]).toEqual(['day'])
      const start = wrapper.emitted('update:viewStart')!.at(-1)![0] as number
      expect(start).toBeLessThan(2024 + 61 / 366)
      expect(start).toBeGreaterThan(2024 + 55 / 366)
      wrapper.unmount()
    })

    it('shows each event on its own once the view is at their scale', () => {
      const wrapper = mountBlock({ events: shortRun(5), scale: 'day', viewStart: 2024.16 })
      expect(wrapper.find('.tlv__group').exists()).toBe(false)
      wrapper.unmount()
    })
  })
})
