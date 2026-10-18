import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { GRAPH_SETTINGS_DEFAULTS, type GraphSettings } from '@/api/graph'
import GraphFilterCard from './GraphFilterCard.vue'

const settings: GraphSettings = structuredClone(GRAPH_SETTINGS_DEFAULTS)
const types = [
  { id: 'char', name: '角色', color: 'entity-character', shape: 'circle', count: 2 },
  { id: 'loc', name: '地點', color: 'entity-location', shape: 'diamond', count: 1 },
]
const kinds = [{ kind: '出身', count: 1 }]

function mountCard(current: GraphSettings = settings) {
  return mount(GraphFilterCard, { props: { settings: current, types, kinds, showAliasesOff: false } })
}

beforeEach(() => setActivePinia(createPinia()))

describe('GraphFilterCard', () => {
  it('hides a type by adding it to the hidden list', async () => {
    const wrapper = mountCard()
    const typeBoxes = wrapper.findAll('input[type="checkbox"]').slice(0, 2)
    await typeBoxes[1].setValue(false)
    expect(wrapper.emitted('change')?.[0]).toEqual([{ filters: { typeIds: ['loc'] } }])
  })

  it('shows a hidden type again by removing it from the list', async () => {
    const wrapper = mountCard({ ...settings, filters: { ...settings.filters, typeIds: ['loc'] } })
    const typeBoxes = wrapper.findAll('input[type="checkbox"]')
    expect((typeBoxes[1].element as HTMLInputElement).checked).toBe(false)
    await typeBoxes[1].setValue(true)
    expect(wrapper.emitted('change')?.[0]).toEqual([{ filters: { typeIds: [] } }])
  })

  it('hides aliases-off relations by default and reports the toggle', async () => {
    const wrapper = mountCard()
    const toggle = wrapper.find('input[data-testid="aliases-off"]')
    expect((toggle.element as HTMLInputElement).checked).toBe(false)
    await toggle.setValue(true)
    expect(wrapper.emitted('aliasesOff')?.[0]).toEqual([true])
  })

  it('emits a force patch from a slider', async () => {
    const wrapper = mountCard()
    const sliders = wrapper.findAll('input[type="range"]')
    await sliders[sliders.length - 1].setValue('300')
    expect(wrapper.emitted('change')?.[0]).toEqual([{ forces: { linkDistance: 300 } }])
  })

  it('emits reset and relayout from the forces section', async () => {
    const wrapper = mountCard()
    const actions = wrapper.findAll('.graph-card__actions button')
    await actions[0].trigger('click')
    await actions[1].trigger('click')
    expect(wrapper.emitted('reset')).toHaveLength(1)
    expect(wrapper.emitted('relayout')).toHaveLength(1)
  })
})

describe('GraphFilterCard fit', () => {
  it('wraps its action buttons and keeps mono counts on one line inside the 240px card', () => {
    expect(readRule('.graph-card__actions')).toMatch(/flex-wrap:\s*wrap/)
    expect(readRule('.graph-card__actions .nl-btn')).toMatch(/max-width:\s*100%/)
    expect(readRule('.graph-card__actions .nl-btn')).toMatch(/white-space:\s*normal/)
    expect(readRule('.graph-card__count')).toMatch(/white-space:\s*nowrap/)
  })
})

describe('GraphFilterCard horizontal containment', () => {
  it('scrolls vertically only and never sideways', () => {
    expect(readRule('.graph-card')).toMatch(/overflow-x:\s*hidden/)
    expect(readRule('.graph-card')).toMatch(/overflow-y:\s*auto/)
    expect(readRule('.graph-card')).not.toMatch(/overflow:\s*auto/)
  })

  it('lets the search input shrink to the card width', () => {
    const wrapper = mountCard()
    expect(wrapper.find('input[type="search"]').classes()).toContain('graph-card__search')
    expect(readRule('.graph-card__search')).toMatch(/width:\s*100%/)
    expect(readRule('.graph-card__search')).toMatch(/min-width:\s*0/)
    expect(readRule('.graph-card__search')).toMatch(/max-width:\s*100%/)
  })

  it('lets flex children and sliders shrink below their intrinsic width', () => {
    expect(readRule('.graph-card__name')).toMatch(/min-width:\s*0/)
    expect(readRule('.graph-card__name')).toMatch(/white-space:\s*nowrap/)
    expect(readRule('.graph-card__name')).toMatch(/text-overflow:\s*ellipsis/)
    expect(readRule('.graph-card__list li')).toMatch(/min-width:\s*0/)
    expect(readRule('.graph-card__field')).toMatch(/max-width:\s*100%/)
    expect(readRule('.graph-card__field input[type=\'range\']')).toMatch(/min-width:\s*0/)
  })

  it('shows the full name of a long type or relation as a tooltip', () => {
    const wrapper = mountCard()
    expect(wrapper.find('.graph-card__name').attributes('title')).toBe('角色')
    expect(wrapper.findAll('.graph-card__name')[2].attributes('title')).toBe('出身')
  })

  it('keeps each slider caption on one line with its full text as a tooltip', () => {
    const wrapper = mountCard()
    const caption = wrapper.find('.graph-card__caption-label')
    expect(caption.attributes('title')).toBe(caption.text())
    expect(readRule('.graph-card__caption-label')).toMatch(/text-overflow:\s*ellipsis/)
    expect(readRule('.graph-card__caption-label')).toMatch(/white-space:\s*nowrap/)
  })

  it('keeps checkboxes at their natural size and values right aligned in tabular digits', () => {
    expect(readRule('.graph-card__row input')).toMatch(/flex:\s*none/)
    expect(readRule('.graph-card__value')).toMatch(/text-align:\s*right/)
    expect(readRule('.graph-card__value')).toMatch(/font-variant-numeric:\s*tabular-nums/)
  })

  it('has no fixed width wider than the 240px card', () => {
    const widths = [...styleBlock().matchAll(/(?<![-\w])width:\s*(\d+)px/g)].map((m) => Number(m[1]))
    expect(widths.length).toBeGreaterThan(0)
    for (const width of widths) expect(width).toBeLessThanOrEqual(240)
  })
})

describe('GraphFilterCard overlay bounds', () => {
  it('caps its height inside the dock and scrolls its own content', () => {
    expect(readRule('.graph-card')).toMatch(/max-height:\s*100%/)
    expect(readRule('.graph-card')).toMatch(/min-height:\s*0/)
    expect(readRule('.graph-card')).toMatch(/flex:\s*0 1 auto/)
  })

  it('is a labeled, focusable scroll region so keyboard users can reach every section', () => {
    const wrapper = mountCard()
    const card = wrapper.find('.graph-card')
    expect(card.attributes('role')).toBe('region')
    expect(card.attributes('aria-label')).toBeTruthy()
    expect(card.attributes('tabindex')).toBe('0')
  })

  it('keeps every section collapsible with a summary', () => {
    const wrapper = mountCard()
    const sections = wrapper.findAll('details.graph-card__section')
    expect(sections).toHaveLength(3)
    for (const section of sections) expect(section.find(':scope > summary').exists()).toBe(true)
  })
})

function styleBlock(): string {
  const source = readFileSync(resolve(process.cwd(), 'src/components/graph/GraphFilterCard.vue'), 'utf8')
  return source.slice(source.indexOf('<style scoped>'))
}

function readRule(selector: string): string {
  const css = styleBlock()
  const start = css.indexOf(`${selector} {`)
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start))
}
