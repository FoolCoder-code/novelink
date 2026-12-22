import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Connection } from '@/graph/connections'
import GraphConnections from './GraphConnections.vue'
import GraphInspector, { type InspectorTarget } from './GraphInspector.vue'

const self: InspectorTarget = { id: 'a', name: '林默', handle: 'Lin', typeName: '角色', shape: 'circle', color: 'entity-character' }

const connections: Connection[] = [
  {
    edgeId: 'e1',
    kind: '出身',
    direction: 'out',
    other: { id: 'b', name: '灰港', handle: '', typeId: 'loc', typeName: '地點', shape: 'diamond', color: 'entity-location' },
  },
]

function mountWith(node: InspectorTarget | null = self, focus = false) {
  return mount(GraphInspector, {
    props: { node, connections, focus, hops: 1 },
    attachTo: document.body,
  })
}

beforeEach(() => setActivePinia(createPinia()))

describe('GraphInspector', () => {
  it('shows the select-a-node hint and no details when nothing is selected', () => {
    const wrapper = mountWith(null)
    expect(wrapper.text()).toContain('選取一個節點')
    expect(wrapper.find('h2').exists()).toBe(false)
    expect(wrapper.findComponent(GraphConnections).exists()).toBe(false)
  })

  it('shows the node name, type and handle in the header', () => {
    const wrapper = mountWith()
    expect(wrapper.find('.graph-inspector__title h2').text()).toBe('林默')
    expect(wrapper.find('.graph-inspector__caption').text()).toContain('@Lin')
  })

  it('passes the connections to the connection list and relays a neighbor selection', async () => {
    const wrapper = mountWith()
    expect(wrapper.findComponent(GraphConnections).props('connections')).toEqual(connections)
    wrapper.findComponent(GraphConnections).vm.$emit('select', 'b')
    expect(wrapper.emitted('select')).toEqual([['b']])
  })

  it('emits open, addRelation and the focus toggle', async () => {
    const wrapper = mountWith()
    const buttons = wrapper.findAll('.graph-inspector__actions button')
    expect(buttons[0].classes()).toContain('nl-btn--primary')
    await buttons[0].trigger('click')
    await buttons[1].trigger('click')
    await wrapper.find('.graph-inspector__focus button').trigger('click')
    expect(wrapper.emitted('open')).toHaveLength(1)
    expect(wrapper.emitted('addRelation')).toHaveLength(1)
    expect(wrapper.emitted('update:focus')).toEqual([[true]])
  })

  it('enables the hops select only while focus is on', () => {
    expect(mountWith(self, false).find('.graph-inspector__hops select').attributes('disabled')).toBeDefined()
    expect(mountWith(self, true).find('.graph-inspector__hops select').attributes('disabled')).toBeUndefined()
  })
})

describe('GraphInspector layout', () => {
  it('keeps the hops label on one line and the select at a width that fits the panel', () => {
    expect(readRule('.graph-inspector__hops span')).toMatch(/white-space:\s*nowrap/)
    const width = Number(readRule('.graph-inspector__hops select').match(/width:\s*(\d+)px/)?.[1])
    expect(width).toBeGreaterThan(0)
    expect(width).toBeLessThanOrEqual(120)
  })

  it('truncates long names with an ellipsis and a tooltip', () => {
    const wrapper = mountWith()
    expect(readRule('.graph-inspector__title h2')).toMatch(/text-overflow:\s*ellipsis/)
    expect(wrapper.find('.graph-inspector__title h2').attributes('title')).toBe('林默')
  })

  it('keeps the action buttons in view and scrolls only the connection rows', () => {
    expect(readRule('.graph-inspector')).toMatch(/overflow:\s*hidden/)
    expect(readRule('.graph-inspector__actions')).toMatch(/flex:\s*none/)
  })
})

function readRule(selector: string): string {
  const source = readFileSync(resolve(process.cwd(), 'src/components/graph/GraphInspector.vue'), 'utf8')
  const css = source.slice(source.indexOf('<style scoped>'))
  const start = css.indexOf(`${selector} {`)
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start))
}
