import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import * as timelineApi from '@/api/timeline'
import TimelineLinkLayer from '@/components/timeline/TimelineLinkLayer.vue'
import { useEventLinksStore } from '@/stores/eventLinks'
import { useTimelineLayoutStore } from '@/stores/timelineLayout'
import { useSessionStore } from '@/stores/session'
import { NO_LANE } from '@/timeline/eventList'
import { writeFoldLocks } from '@/timeline/foldLocks'
import { GREGORIAN } from '@/timeline/rulesetMath'
import TimelineEventStylePreview from './TimelineEventStylePreview.vue'

vi.mock('@/api/timeline')
vi.mock('@/api/registry')

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia
})

describe('TimelineEventStylePreview', () => {
  it('is one described image over the real timeline block, which takes no input', () => {
    const wrapper = mount(TimelineEventStylePreview, { attachTo: document.body })
    const image = wrapper.get('[role="img"]')
    expect(image.attributes('aria-label')).toContain('範例時間軸')
    const inner = image.get('[inert]')
    expect(inner.attributes('aria-hidden')).toBe('true')
    expect(inner.findAll('.tlv__ev').length).toBeGreaterThan(0)
    wrapper.unmount()
  })

  it('draws its own sample link and leaves the project links and the database alone', () => {
    const links = useEventLinksStore()
    const wrapper = mount(TimelineEventStylePreview, { attachTo: document.body })
    expect(wrapper.findComponent(TimelineLinkLayer).props('links')).toEqual([expect.objectContaining({ aEntryId: 'short', bEntryId: 'run-1' })])
    expect(links.links).toEqual([])
    for (const fn of Object.values(timelineApi)) if (vi.isMockFunction(fn)) expect(fn).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('ignores the fold locks of an open project', () => {
    const session = useSessionStore()
    session.info = { kind: 'project', path: '/p', id: 'p1', name: 'P', groupStatus: null, groupId: null, groupFolder: null }
    writeFoldLocks('p1', { [`${GREGORIAN.id}:${NO_LANE}`]: 'closed', [`${GREGORIAN.id}:block`]: 'closed' })
    const wrapper = mount(TimelineEventStylePreview, { attachTo: document.body })
    expect(wrapper.findAll('.tlv__ev').length).toBeGreaterThan(0)
    expect(wrapper.find('.tlv__folded').exists()).toBe(false)
    wrapper.unmount()
  })

  it('follows every event look choice', async () => {
    const layout = useTimelineLayoutStore()
    const wrapper = mount(TimelineEventStylePreview, { attachTo: document.body })
    const block = () => wrapper.get('[inert] > div')
    expect(wrapper.find('.tlv__group--beam').exists()).toBe(true)
    layout.grouping = 'chip'
    await nextTick()
    expect(wrapper.find('.tlv__group--chip').exists()).toBe(true)
    layout.grouping = 'off'
    await nextTick()
    expect(wrapper.find('.tlv__group').exists()).toBe(false)
    layout.eventDesign = 'card'
    await nextTick()
    expect(wrapper.find('.tlv__ev--card').exists()).toBe(true)
    layout.eventDesign = 'triangle'
    await nextTick()
    expect(wrapper.find('.tlv__ev--triangle').exists()).toBe(true)
    layout.coreFill = 'outline'
    layout.deepTint = true
    await nextTick()
    expect(block().classes()).toEqual(expect.arrayContaining(['tlv--fill-outline', 'tlv--deep']))
    layout.linkByName = 'behind'
    await nextTick()
    expect(wrapper.findComponent(TimelineLinkLayer).props('turnAtName')).toBe(false)
    const stacked = wrapper.findAll('.tlv__ev').map((e) => (e.element as HTMLElement).style.top)
    layout.crowding = 'time'
    await nextTick()
    expect(wrapper.findAll('.tlv__ev').map((e) => (e.element as HTMLElement).style.top)).not.toEqual(stacked)
    wrapper.unmount()
  })
})
