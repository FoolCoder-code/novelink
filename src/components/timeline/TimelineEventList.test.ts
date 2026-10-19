import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import type { EffectiveEvent, Event, EventDate, Lane } from '@/api/timeline'
import TimelineEventList from './TimelineEventList.vue'

const lanes: Lane[] = [{ rulesetId: 'gregorian', id: 'l1', name: '主線', sort: 0, shape: 'circle', color: null, origin: 'own' }]

function item(id: string, title: string, start: EventDate | null, source: EffectiveEvent['source'] = 'own'): EffectiveEvent {
  const event: Event = { rulesetId: null,
    id,
    title,
    laneId: 'l1',
    start,
    end: null,
    precision: start ? 'year' : null,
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

const y = (year: number): EventDate => ({ year, month: null, day: null, hour: null })
const items = [item('a', '舊塔', y(415)), item('b', '潮汐', null, 'group')]

beforeEach(() => setActivePinia(createPinia()))

describe('TimelineEventList', () => {
  it('lists each event with its lane, date and origin mark', () => {
    const wrapper = mount(TimelineEventList, { props: { items, mode: 'list', lanes, selectedId: null } })
    const rows = wrapper.findAll('.tel__row')
    expect(rows).toHaveLength(2)
    expect(rows[0].text()).toContain('舊塔')
    expect(rows[0].text()).toContain('Y415')
    expect(rows[1].text()).toContain('未排程')
    expect(rows[1].find('.tel__origin').text()).toContain('繼承')
    expect(rows[0].find('.tel__origin').exists()).toBe(false)
  })

  it('shows one origin icon per event, project for own events when a group is attached', () => {
    const overridden = { ...item('c', '覆寫', y(420)), source: 'overridden' as const }
    const wrapper = mount(TimelineEventList, {
      props: { items: [item('a', '舊塔', y(415)), overridden, items[1]], mode: 'list', lanes, selectedId: null, projectScope: true },
    })
    const rows = wrapper.findAll('.tel__row')
    expect(rows[0].find('.tel__origin').text()).toContain('專案')
    expect(rows[1].find('.tel__origin').text()).toContain('覆寫')
    expect(rows[2].find('.tel__origin').text()).toContain('繼承')
    expect(rows.map((row) => row.findAll('svg').length)).toEqual([1, 1, 1])
  })

  it('hides the origin of own events in a group window or without an attached group', () => {
    const wrapper = mount(TimelineEventList, { props: { items: [item('a', '舊塔', y(415))], mode: 'list', lanes, selectedId: null } })
    expect(wrapper.find('.tel__origin').exists()).toBe(false)
  })

  it('renders the table with headers, precision and origin columns', () => {
    const wrapper = mount(TimelineEventList, { props: { items, mode: 'table', lanes, selectedId: 'a' } })
    expect(wrapper.findAll('thead th')).toHaveLength(6)
    const rows = wrapper.findAll('tbody tr')
    const cells = (row: number) => rows[row].findAll('td').map((td) => td.text())
    expect(cells(0)).toEqual(['主線', 'Y415', '—', '年 Year', '—'])
    expect(cells(1)[3]).toBe('—')
    expect(cells(1)[4]).toContain('繼承')
    expect(cells(0)[4]).toBe('—')
    expect(rows[0].find('button').attributes('aria-pressed')).toBe('true')
  })

  it('truncates a complete date to the event precision in both modes', () => {
    const full = item('c', '補完', { year: 417, month: 3, day: 14, hour: 0 })
    full.event.precision = 'month'
    const list = mount(TimelineEventList, { props: { items: [full], mode: 'list', lanes, selectedId: null } })
    expect(list.find('.tel__meta').text()).toContain('Y417-03')
    expect(list.find('.tel__meta').text()).not.toContain('Y417-03-14')
    const table = mount(TimelineEventList, { props: { items: [full], mode: 'table', lanes, selectedId: null } })
    expect(table.findAll('tbody td')[1].text()).toBe('Y417-03')
  })

  it('emits select with the clicked item in both modes', async () => {
    const list = mount(TimelineEventList, { props: { items, mode: 'list', lanes, selectedId: null } })
    await list.findAll('.tel__row')[1].trigger('click')
    expect(list.emitted('select')?.[0][0]).toMatchObject({ event: { id: 'b' } })
    const table = mount(TimelineEventList, { props: { items, mode: 'table', lanes, selectedId: null } })
    await table.findAll('tbody button')[0].trigger('click')
    expect(table.emitted('select')?.[0][0]).toMatchObject({ event: { id: 'a' } })
  })

  it('shows an empty message when nothing matches', () => {
    const wrapper = mount(TimelineEventList, { props: { items: [], mode: 'list', lanes, selectedId: null } })
    expect(wrapper.text()).toContain('沒有符合的事件')
  })
})
