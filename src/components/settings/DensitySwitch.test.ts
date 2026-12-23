import { readFileSync } from 'node:fs'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it } from 'vitest'
import DensitySwitch from './DensitySwitch.vue'

beforeEach(() => {
  localStorage.removeItem('novelink.density')
  setActivePinia(createPinia())
})

it('starts compact, names the set on the page and remembers the pick', async () => {
  const wrapper = mount(DensitySwitch)
  expect(document.documentElement.dataset.density).toBe('compact')
  await wrapper.findAll('[role="radio"]')[1]!.trigger('click')
  expect(document.documentElement.dataset.density).toBe('comfortable')
  expect(localStorage.getItem('novelink.density')).toBe('comfortable')
})

it('only makes sizes larger, and only those that the compact set has', () => {
  const css = readFileSync('src/styles/tokens.css', 'utf8')
  const sizes = (text: string) => new Map([...text.matchAll(/(--[a-z0-9-]+): (\d+)px;/g)].map((m) => [m[1]!, Number(m[2])]))
  const at = css.indexOf(':root[data-density="comfortable"]')
  const compact = sizes(css.slice(0, at))
  const roomy = sizes(css.slice(at))
  expect(roomy.size).toBeGreaterThan(8)
  for (const [name, size] of roomy) expect(size, name).toBeGreaterThan(compact.get(name) ?? Infinity)
})
