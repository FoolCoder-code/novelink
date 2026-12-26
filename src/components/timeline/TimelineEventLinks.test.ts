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

const options = (wrapper: ReturnType<typeof mountLinks>) => wrapper.findAll('.tel__option-name').map((o) => o.text())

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

  it('offers the eight events nearest in time, nearest first, once the search opens', async () => {
    const many = [selected, ...[2, 40, 3, 9, 6, 30, 12, 15, 20, 50].map((y) => ev(`e${y}`, `E${y}`, d(y)))]
    const wrapper = mount(TimelineEventLinks, { props: { event: selected, events: many, links: [] } })
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
    await wrapper.find('[role="combobox"]').trigger('focus')
    expect(options(wrapper)).toEqual(['E2', 'E3', 'E6', 'E9', 'E12', 'E15', 'E20', 'E30'])
  })

  it('opens the linked event from its row', async () => {
    const wrapper = mountLinks()
    await wrapper.find('.tel__row').trigger('click')
    expect(wrapper.emitted('open')).toEqual([['b']])
  })

  it('removes a link through its labelled button', async () => {
    const wrapper = mountLinks()
    const remove = wrapper.findAll('button').find((b) => b.attributes('aria-label')?.includes('Remove link to Storm'))
    await remove!.trigger('click')
    expect(useEventLinksStore().remove).toHaveBeenCalledWith('l1')
  })

  it('offers only scheduled events of this project as link targets', async () => {
    const wrapper = mountLinks()
    await wrapper.find('[role="combobox"]').trigger('focus')
    expect(options(wrapper)).toEqual(['Storm', 'Storehouse'])
  })

  it('filters the targets by name', async () => {
    const wrapper = mountLinks()
    await wrapper.find('[role="combobox"]').setValue('store')
    expect(options(wrapper)).toEqual(['Storehouse'])
  })

  it('picks a target by keyboard and shows its name in the field', async () => {
    const wrapper = mountLinks()
    const box = wrapper.find('[role="combobox"]')
    await box.setValue('st')
    await box.trigger('keydown', { key: 'ArrowDown' })
    await box.trigger('keydown', { key: 'Enter' })
    expect((box.element as HTMLInputElement).value).toBe('Storehouse')
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
  })

  it('creates a link with the chosen pair of sides', async () => {
    const wrapper = mountLinks()
    await wrapper.find('[role="combobox"]').setValue('store')
    await wrapper.find('[role="option"]').trigger('click')
    const pairs = wrapper.findAll('[role="radio"]')
    expect(pairs.map((p) => p.attributes('aria-label'))).toEqual([
      '本事件開始 · 對方開始 this start · their start',
      '本事件開始 · 對方結束 this start · their end',
      '本事件結束 · 對方開始 this end · their start',
      '本事件結束 · 對方結束 this end · their end',
    ])
    // Each picture joins the ends its name gives: the left end for a start, the right end for an end.
    const ends = (d: string) => { const n = d.match(/[\d.]+/g)!; return [n[0], n.at(-2)] }
    expect(pairs.map((p) => ends(p.get('.tel__glyph-link').attributes('d')!))).toEqual([
      ['9', '9'],
      ['9', '39'],
      ['39', '9'],
      ['39', '39'],
    ])
    await pairs[2].trigger('click')
    await wrapper.findAll('button').find((b) => b.text().includes('Add link'))!.trigger('click')
    expect(useEventLinksStore().create).toHaveBeenCalledWith('a', 'end', 'c', 'start')
  })

  it('lays the pairs out in one column when a second language makes their names longer', async () => {
    const { useLanguageStore } = await import('@/stores/language')
    useLanguageStore().secondary = 'off'
    const wrapper = mountLinks()
    expect(wrapper.get('.tel__pairs').classes()).not.toContain('tel__pairs--one')
    useLanguageStore().secondary = 'en'
    await wrapper.vm.$nextTick()
    expect(wrapper.get('.tel__pairs').classes()).toContain('tel__pairs--one')
  })

  it('previews the link on the timeline: the event the list is on, then the picked one, with the pair pointed at or chosen', async () => {
    const wrapper = mountLinks()
    const store = useEventLinksStore()
    expect(store.preview).toBeNull()
    const box = wrapper.find('[role="combobox"]')
    await box.setValue('store')
    expect(store.preview).toEqual({ aEntryId: 'a', aSide: 'start', bEntryId: 'c', bSide: 'start' })
    await wrapper.find('[role="option"]').trigger('click')
    const pairs = wrapper.findAll('[role="radio"]')
    await pairs[3].trigger('pointerenter')
    expect(store.preview).toEqual({ aEntryId: 'a', aSide: 'end', bEntryId: 'c', bSide: 'end' })
    await pairs[3].trigger('pointerleave')
    await pairs[1].trigger('click')
    expect(store.preview).toEqual({ aEntryId: 'a', aSide: 'start', bEntryId: 'c', bSide: 'end' })
    wrapper.unmount()
    expect(store.preview).toBeNull()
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
