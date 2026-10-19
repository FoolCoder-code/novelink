import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EffectiveEvent, EventDate, Lane } from '@/api/timeline'
import type { Ruleset } from '@/db/calendar'
import { emptyDraft } from '@/timeline/draft'
import { GREGORIAN } from '@/timeline/rulesetMath'
import TimelineBlock from './TimelineBlock.vue'

function ev(id: string, title: string, start: EventDate | null, laneId: string | null): EffectiveEvent {
  const event: EffectiveEvent['event'] = {
    id,
    title,
    rulesetId: null,
    laneId,
    start,
    end: null,
    precision: start ? 'day' : null,
    locationEntryId: null,
    sceneId: null,
    description: null,
    image: null,
    participants: [],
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

function mountBlock(props: Partial<InstanceType<typeof TimelineBlock>['$props']> = {}) {
  return mount(TimelineBlock, {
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

  it('draws the arrows row above the tick row in one axis', () => {
    const wrapper = mountBlock()
    expect(wrapper.findAll('.tlv__row--axis .tlv__nav button')).toHaveLength(6)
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
    expect(wrapper.find('.tlv__track[data-lane-key="l1"]').attributes('style')).toContain('height: 120px')
    wrapper.unmount()
  })

  it('moves an event to a lane of another block by keyboard, for the write to refuse', async () => {
    const commitSpan = vi.fn(async () => true)
    const otherLane: Lane = { ...lane, id: 'l2', rulesetId: 'lunar' }
    const wrapper = mountBlock({ allLanes: [lane, otherLane], lanes: [lane], spanSave: { waitIfSaving: () => false, formBlocks: () => false, saveIssue: () => null, commitSpan } })
    await wrapper.find('button.tlv__ev').trigger('keydown', { key: 'ArrowDown', altKey: true })
    expect(commitSpan).toHaveBeenCalledWith('a', expect.anything(), 'l2', expect.anything())
    wrapper.unmount()
  })

  it('never disables the to-edge arrows, and jumps to the first and last event', async () => {
    const wrapper = mountBlock({ events: [ev('a', 'Dated', day, 'l1')] })
    const button = (name: string) => wrapper.findAll('button').find((b) => b.attributes('aria-label')?.startsWith(name))!
    expect(button('捲到開頭').attributes('disabled')).toBeUndefined()
    expect(button('捲到結尾').attributes('disabled')).toBeUndefined()
    await button('捲到開頭').trigger('click')
    expect(wrapper.emitted('update:viewStart')?.at(-1)?.[0]).toBe(2023)
    await button('捲到結尾').trigger('click')
    expect(wrapper.emitted('update:viewStart')?.at(-1)?.[0]).toBe(2026)
    wrapper.unmount()
  })

  it('jumps to year 0 from either edge when the block has no events, and steps past it', async () => {
    const wrapper = mountBlock({ events: [], viewStart: 50 })
    const button = (name: string) => wrapper.findAll('button').find((b) => b.attributes('aria-label')?.startsWith(name))!
    await button('捲到開頭').trigger('click')
    await button('捲到結尾').trigger('click')
    expect(wrapper.emitted('update:viewStart')?.map((call) => call[0])).toEqual([0, 0])
    await button('往前 1 年').trigger('click')
    expect(wrapper.emitted('update:viewStart')?.at(-1)?.[0]).toBe(49)
    wrapper.unmount()
  })

  it('emits update:viewStart when the forward arrow is clicked', async () => {
    const wrapper = mountBlock()
    await wrapper.findAll('button').find((b) => b.attributes('aria-label')?.startsWith('往後 1 年'))!.trigger('click')
    expect(wrapper.emitted('update:viewStart')?.[0]?.[0]).toEqual(expect.any(Number))
    wrapper.unmount()
  })
})
