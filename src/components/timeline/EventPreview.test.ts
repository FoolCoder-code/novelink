import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EffectiveEvent, Event, Lane } from '@/api/timeline'
import { listTypes } from '@/api/world'
import EntityShape from '@/components/db/EntityShape.vue'
import { formatToken } from '@/db/mentionToken'
import EventPreview from './EventPreview.vue'
import previewSource from './EventPreview.vue?raw'

vi.mock('@/api/world')

const lanes: Lane[] = [
  { id: 'l1', name: '主線', sort: 0, origin: 'own' },
  { id: 'g1', name: '群組軸', sort: 1, origin: 'group' },
]

const entries = [
  { id: 'e1', name: '林默', typeId: 't1' },
  { id: 'e2', name: '舊塔', typeId: 't2' },
]

function ev(overrides: Partial<Event> = {}, source: EffectiveEvent['source'] = 'own', overridden: string[] = []): EffectiveEvent {
  const event: Event = {
    id: 'ev1',
    title: '倉庫之夜',
    laneId: 'l1',
    start: { year: 417, month: 3, day: 14, hour: null },
    end: { year: 417, month: 3, day: 20, hour: null },
    precision: 'day',
    locationEntryId: 'e2',
    sceneId: null,
    description: null,
    image: null,
    participants: ['e1'],
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  }
  return { event, source, overriddenFields: overridden as EffectiveEvent['overriddenFields'] }
}

function mountPreview(event: EffectiveEvent | null, group = false) {
  return mount(EventPreview, {
    props: { event, lanes, entries, dbPath: '/db/t2/e2', group },
    global: { plugins: [createPinia()], stubs: { RouterLink: RouterLinkStub } },
  })
}

describe('EventPreview', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.mocked(listTypes).mockResolvedValue([
      { entryType: { id: 't1', name: '人物', color: '#c06040', shape: 'diamond', sort: 0 }, source: 'own' },
      { entryType: { id: 't2', name: '地點', color: '#406080', shape: 'hexagon', sort: 1 }, source: 'own' },
    ])
  })

  it('shows a plain empty state and no buttons when no event is selected', () => {
    const wrapper = mountPreview(null)
    expect(wrapper.text()).toContain('選取一個事件以預覽')
    expect(wrapper.findAll('button')).toHaveLength(0)
  })

  it('truncates a complete date range to the event precision', () => {
    const wrapper = mountPreview(
      ev({
        start: { year: 417, month: 3, day: 14, hour: 0 },
        end: { year: 418, month: 1, day: 1, hour: 0 },
        precision: 'month',
      }),
    )
    expect(wrapper.text()).toContain('Y417-03 – Y418-01')
    expect(wrapper.text()).not.toContain('Y417-03-14')
  })

  it('shows the name, lane with its origin, the date range, precision, place and participants', () => {
    const wrapper = mountPreview(ev())
    expect(wrapper.find('.ep__title').text()).toBe('倉庫之夜')
    expect(wrapper.find('.ep__row').text()).toContain('主線')
    expect(wrapper.find('.ep__row').text()).toContain('自有')
    expect(wrapper.text()).toContain('Y417-03-14 – Y417-03-20')
    expect(wrapper.text()).toContain('舊塔')
    expect(wrapper.findAll('.ep__people li').map((li) => li.text())).toEqual(['林默'])
  })

  it('gives each participant its entity type shape and color', async () => {
    const wrapper = mountPreview(ev())
    await flushPromises()
    const marker = wrapper.findComponent(EntityShape)
    expect(marker.props('shape')).toBe('diamond')
    expect(marker.props('color')).toBe('#c06040')
  })

  it('reads an unscheduled event and a missing precision as plain text', () => {
    const wrapper = mountPreview(ev({ start: null, end: null, precision: null, locationEntryId: null, participants: [] }))
    expect(wrapper.text()).toContain('未排程')
    expect(wrapper.text()).toContain('依已填欄位')
    expect(wrapper.text()).toContain('（未設定）')
    expect(wrapper.text()).toContain('（無）')
  })

  it('replaces mention tokens in the description with the entry name and drops stray markers', () => {
    const token = formatToken({ kind: 'entry', entryId: 'e1' })
    const wrapper = mountPreview(ev({ description: `與${token}在塔前相遇` }))
    expect(wrapper.find('.ep__desc p').text()).toBe('與林默在塔前相遇')
  })

  it('omits the description block when the event has none', () => {
    const wrapper = mountPreview(ev({ description: null }))
    expect(wrapper.find('.ep__desc').exists()).toBe(false)
  })

  it('marks an inherited event with its group origin and each overridden field', () => {
    const wrapper = mountPreview(ev({}, 'overridden', ['title', 'start', 'end', 'precision']))
    expect(wrapper.find('.ep__head .nl-tag').text()).toContain('↓ 群組')
    expect(wrapper.find('.ep__title').text()).toBe('倉庫之夜')
    expect(wrapper.findAll('.nl-tag').filter((tag) => tag.text().includes('覆寫'))).toHaveLength(3)
  })

  it('lays a group lane out with the group origin', () => {
    const wrapper = mountPreview(ev({ laneId: 'g1' }, 'group'))
    expect(wrapper.find('.ep__row').text()).toContain('群組軸')
    expect(wrapper.find('.ep__row').text()).toContain('群組')
  })

  it('offers edit and delete for an own event, delete in the danger color', async () => {
    const wrapper = mountPreview(ev())
    const edit = wrapper.findAll('button').find((b) => b.text().includes('編輯'))!
    const remove = wrapper.findAll('button').find((b) => b.text().includes('刪除'))!
    expect(remove.classes()).toContain('ep__delete')
    await edit.trigger('click')
    await remove.trigger('click')
    expect(wrapper.emitted('edit')).toHaveLength(1)
    expect(wrapper.emitted('delete')).toHaveLength(1)
  })

  it('paints the delete action with the danger token', () => {
    expect(previewSource).toMatch(/\.ep__delete\s*\{\s*color:\s*var\(--danger\)/)
  })

  it('offers edit but no delete for an inherited event', () => {
    const wrapper = mountPreview(ev({}, 'group'))
    expect(wrapper.findAll('button').map((b) => b.text())).toEqual(['編輯 Edit'])
  })

  it('links to the place in the database for the project or the group', () => {
    expect(mountPreview(ev()).findComponent(RouterLinkStub).props('to')).toBe('/db/t2/e2')
    expect(mountPreview(ev(), true).text()).toContain('在群組設定庫開啟')
  })

  it('hides the database link when there is no place', () => {
    const wrapper = mount(EventPreview, {
      props: { event: ev(), lanes, entries, dbPath: null, group: false },
      global: { plugins: [createPinia()], stubs: { RouterLink: RouterLinkStub } },
    })
    expect(wrapper.findComponent(RouterLinkStub).exists()).toBe(false)
  })
})
