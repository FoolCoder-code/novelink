import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EffectiveEvent, EventDate, EventLink, EventSource } from '@/api/timeline'
import { useEventLinksStore } from '@/stores/eventLinks'
import TimelineEventLinks from './TimelineEventLinks.vue'

const d = (year: number): EventDate => ({ year, month: null, day: null, hour: null })

function ev(id: string, title: string, start: EventDate | null, source: EventSource = 'own'): EffectiveEvent {
  const event = { rulesetId: null,
    id,
    title,
    laneId: null,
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
  } as EffectiveEvent['event']
  return { event, source, overriddenFields: [] }
}

const selected = ev('a', 'Arrival', d(1))
const events = [
  selected,
  ev('b', 'Storm', d(3)),
  ev('c', 'Storehouse', d(5)),
  ev('g', 'Group feast', d(2), 'group'),
  ev('u', 'Unscheduled note', null),
]

const links: EventLink[] = [{ id: 'l1', aEntryId: 'b', aSide: 'end', bEntryId: 'a', bSide: 'start' }]

function mountLinks(item = selected, list: EventLink[] = links) {
  return mount(TimelineEventLinks, { props: { event: item, events, links: list } })
}

beforeEach(() => {
  setActivePinia(createPinia())
  const store = useEventLinksStore()
  vi.spyOn(store, 'create').mockResolvedValue(true)
  vi.spyOn(store, 'remove').mockResolvedValue(true)
})

describe('TimelineEventLinks', () => {
  it('lists the links of the selected event with their sides', () => {
    const wrapper = mountLinks()
    expect(wrapper.find('.nl-item__name').text()).toBe('Storm')
    expect(wrapper.find('.nl-item__end').text()).toBe('本事件開始 · 對方結束 this start · their end')
  })

  it('offers only the four events nearest in time, nearest first', () => {
    const many = [selected, ...[2, 40, 3, 9, 6, 30].map((y) => ev(`e${y}`, `E${y}`, d(y)))]
    const wrapper = mount(TimelineEventLinks, { props: { event: selected, events: many, links: [] } })
    expect(wrapper.findAll('.tel__candidates .nl-item__name').map((b) => b.text())).toEqual(['E2', 'E3', 'E6', 'E9'])
  })

  it('removes a link through its labelled button', async () => {
    const wrapper = mountLinks()
    const remove = wrapper.findAll('button').find((b) => b.attributes('aria-label')?.includes('Remove link to Storm'))
    await remove!.trigger('click')
    expect(useEventLinksStore().remove).toHaveBeenCalledWith('l1')
  })

  it('offers only scheduled events of this project as link targets', () => {
    const names = mountLinks().findAll('.tel__candidates .nl-item__name').map((b) => b.text())
    expect(names).toEqual(['Storm', 'Storehouse'])
  })

  it('filters the targets by name', async () => {
    const wrapper = mountLinks()
    await wrapper.find('input[type="search"]').setValue('store')
    expect(wrapper.findAll('.tel__candidates .nl-item__name').map((b) => b.text())).toEqual(['Storehouse'])
  })

  it('creates a link with the chosen sides', async () => {
    const wrapper = mountLinks()
    await wrapper.find('input[type="search"]').setValue('store')
    await wrapper.find('.tel__candidates button').trigger('click')
    const radios = wrapper.findAll('[role="radio"]')
    await radios[1].trigger('click')
    await radios[2].trigger('click')
    await wrapper.findAll('button').find((b) => b.text().includes('Add link'))!.trigger('click')
    expect(useEventLinksStore().create).toHaveBeenCalledWith('a', 'end', 'c', 'start')
  })

  it('keeps the add button disabled until a target is picked', () => {
    const add = mountLinks().findAll('button').find((b) => b.text().includes('Add link'))!
    expect(add.attributes('disabled')).toBeDefined()
  })

  it('has no primary button', () => {
    expect(mountLinks().find('.nl-btn--primary').exists()).toBe(false)
  })

  it('disables adding for an unscheduled event and gives the reason as a tooltip', () => {
    const wrapper = mountLinks(ev('u', 'Unscheduled note', null))
    const control = wrapper.find('.tel__add')
    expect(control.attributes('title')).toContain('Set a start date first')
    expect(wrapper.findAll('.tel__add button').every((b) => b.attributes('disabled') !== undefined)).toBe(true)
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('darkens and makes inert the add control of a group event', () => {
    const wrapper = mountLinks(ev('g', 'Group feast', d(2), 'group'))
    const control = wrapper.find('.tel__add')
    expect(control.classes()).toContain('nl-locked')
    expect(control.attributes('aria-disabled')).toBe('true')
    expect(control.attributes('inert')).toBeDefined()
    expect(control.attributes('title')).toContain('Group events cannot be linked')
  })

  it('keeps the panel one column wide so long names shrink', () => {
    const css = readFileSync(join(process.cwd(), 'src/components/timeline/TimelineEventLinks.vue'), 'utf8')
    expect(css).toMatch(/\.tel \{[^}]*grid-template-columns: minmax\(0, 1fr\)/)
    expect(css).toMatch(/\.tel \{[^}]*min-width: 0/)
  })
})
