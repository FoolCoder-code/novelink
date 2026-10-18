import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import GraphInspector, { type InspectorRelation, type InspectorTarget } from './GraphInspector.vue'

const self: InspectorTarget = { id: 'a', name: '林默', handle: 'Lin', typeName: '角色', shape: 'circle', color: 'entity-character' }
const harbor: InspectorTarget = { id: 'b', name: '灰港', handle: 'Harbor', typeName: '地點', shape: 'diamond', color: 'entity-location' }
const guild: InspectorTarget = { id: 'g', name: '灰港商會', handle: 'Guild', typeName: '勢力', shape: 'hexagon', color: 'entity-faction' }

const relations: InspectorRelation[] = [
  { edgeId: 'e1', kind: '出身', direction: 'out', other: harbor },
  { edgeId: 'e2', kind: '隸屬', direction: 'out', other: guild },
  { edgeId: 'e3', kind: '持有', direction: 'in', other: guild },
]

function mountWith(list: InspectorRelation[]) {
  return mount(GraphInspector, {
    props: { node: self, relations: list, focus: false, hops: 1 },
    attachTo: document.body,
  })
}

beforeEach(() => setActivePinia(createPinia()))

describe('GraphInspector', () => {
  it('shows a single relation as one design row', () => {
    const wrapper = mountWith([relations[0]])
    const rows = wrapper.findAll('.graph-inspector__rows > li')
    expect(rows).toHaveLength(1)
    expect(rows[0].find('.graph-inspector__badge').exists()).toBe(false)
    expect(rows[0].text()).toContain('出身')
    expect(rows[0].text()).toContain('灰港')
  })

  it('groups relations to the same neighbor with a count badge and one child row each', () => {
    const wrapper = mountWith(relations)
    const groups = wrapper.findAll('.graph-inspector__rows > li')
    expect(groups).toHaveLength(2)
    const guildGroup = groups[1]
    expect(guildGroup.find('.graph-inspector__badge').text()).toBe('2')
    const children = guildGroup.findAll('.graph-inspector__child')
    expect(children.map((c) => c.find('.graph-inspector__kind').text())).toEqual(['隸屬', '持有'])
    expect(children.map((c) => c.find('.graph-inspector__arrow').attributes('aria-label'))).toEqual(['out', 'in'])
  })

  it('emits select with the neighbor id when a group or single row is clicked', async () => {
    const wrapper = mountWith(relations)
    await wrapper.findAll('.graph-inspector__rows > li')[1].find('button').trigger('click')
    expect(wrapper.emitted('select')).toEqual([['g']])
    await wrapper.findAll('.graph-inspector__rows > li')[0].find('button').trigger('click')
    expect(wrapper.emitted('select')?.[1]).toEqual(['b'])
  })

  it('emits open, addRelation and the focus toggle', async () => {
    const wrapper = mountWith(relations)
    const buttons = wrapper.findAll('.graph-inspector__actions button')
    expect(buttons[0].classes()).toContain('nl-btn--primary')
    await buttons[0].trigger('click')
    await buttons[1].trigger('click')
    await wrapper.find('.graph-inspector__focus button').trigger('click')
    expect(wrapper.emitted('open')).toHaveLength(1)
    expect(wrapper.emitted('addRelation')).toHaveLength(1)
    expect(wrapper.emitted('update:focus')).toEqual([[true]])
  })
})

describe('GraphInspector layout', () => {
  it('keeps the hops label on one line and the select at a width that fits the panel', () => {
    expect(readRule('.graph-inspector__hops span')).toMatch(/white-space:\s*nowrap/)
    const width = Number(readRule('.graph-inspector__hops select').match(/width:\s*(\d+)px/)?.[1])
    expect(width).toBeGreaterThan(0)
    expect(width).toBeLessThanOrEqual(120)
  })

  it('truncates long names and relation kinds with an ellipsis and a tooltip', () => {
    const wrapper = mountWith(relations)
    expect(readRule('.graph-inspector__title h2')).toMatch(/text-overflow:\s*ellipsis/)
    expect(wrapper.find('.graph-inspector__title h2').attributes('title')).toBe('林默')
    expect(readRule('.graph-inspector__kind')).toMatch(/white-space:\s*nowrap/)
    expect(wrapper.find('.graph-inspector__kind').attributes('title')).toBe('出身')
  })

  it('scrolls vertically only inside the panel', () => {
    expect(readRule('.graph-inspector')).toMatch(/overflow-x:\s*hidden/)
    expect(readRule('.graph-inspector')).toMatch(/overflow-y:\s*auto/)
  })
})

function readRule(selector: string): string {
  const source = readFileSync(resolve(process.cwd(), 'src/components/graph/GraphInspector.vue'), 'utf8')
  const css = source.slice(source.indexOf('<style scoped>'))
  const start = css.indexOf(`${selector} {`)
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start))
}
