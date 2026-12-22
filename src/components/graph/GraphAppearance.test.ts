import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it } from 'vitest'
import { GRAPH_SETTINGS_DEFAULTS } from '@/api/graph'
import GraphAppearance from './GraphAppearance.vue'

beforeEach(() => setActivePinia(createPinia()))
const mountLook = () => mount(GraphAppearance, { props: { settings: structuredClone(GRAPH_SETTINGS_DEFAULTS) } })

it('holds the switches and sliders of the looks and of the forces', async () => {
  const wrapper = mountLook()
  expect(wrapper.findAll('input[type="checkbox"]')).toHaveLength(3)
  const sliders = wrapper.findAll('input[type="range"]')
  expect(sliders).toHaveLength(7)
  await sliders[1].setValue('1.5')
  await sliders[6].setValue('300')
  expect(wrapper.emitted('change')).toEqual([[{ display: { nodeSize: 1.5 } }], [{ forces: { linkDistance: 300 } }]])
})

it('asks for the defaults and for a new layout', async () => {
  const wrapper = mountLook()
  for (const button of wrapper.findAll('.graph-look__actions button')) await button.trigger('click')
  expect([wrapper.emitted('reset'), wrapper.emitted('relayout')].map((e) => e?.length)).toEqual([1, 1])
})
