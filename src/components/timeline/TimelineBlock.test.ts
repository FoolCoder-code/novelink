import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import type { EffectiveEvent, EventDate, Lane } from '@/api/timeline'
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
      zoomIndex: 2,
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

  it('emits update:viewStart when the forward arrow is clicked', async () => {
    const wrapper = mountBlock()
    await wrapper.findAll('button').find((b) => b.attributes('aria-label')?.startsWith('往後 1 年'))!.trigger('click')
    expect(wrapper.emitted('update:viewStart')?.[0]?.[0]).toEqual(expect.any(Number))
    wrapper.unmount()
  })
})
