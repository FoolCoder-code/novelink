import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, expect, it } from 'vitest'
import { useAppearanceStore } from '@/stores/appearance'
import BackgroundSettings from './BackgroundSettings.vue'

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  setActivePinia(createPinia())
})

it('switches the background mode and shows that mode\'s own options', async () => {
  const wrapper = mount(BackgroundSettings)
  expect(wrapper.text()).toContain('Dot size')
  const radios = wrapper.findAll('.nl-bg__modes [role="radio"]')
  expect(radios).toHaveLength(4)
  await radios[2]!.trigger('click')
  expect(useAppearanceStore().state.mode).toBe('contour')
  expect(wrapper.text()).toContain('Spotlight')
  expect(wrapper.text()).not.toContain('Dot size')
})

it('arrow keys move the selection', async () => {
  const wrapper = mount(BackgroundSettings, { attachTo: document.body })
  await wrapper.findAll('[role="radio"]')[1]!.trigger('keydown', { key: 'ArrowRight' })
  expect(useAppearanceStore().state.mode).toBe('contour')
  wrapper.unmount()
})

it('hides density and motion for "none" but keeps the glass effects', async () => {
  const wrapper = mount(BackgroundSettings)
  await wrapper.findAll('[role="radio"]')[0]!.trigger('click')
  expect(wrapper.find('input[type="range"]').exists()).toBe(false)
  expect(wrapper.find('#bg-animate').exists()).toBe(false)
  await wrapper.get('#bg-highlight').trigger('click')
  expect(useAppearanceStore().state.glassHighlight).toBe(true)
})

it('sets the glass level and puts it on the page root', async () => {
  const wrapper = mount(BackgroundSettings)
  const levels = wrapper.findAll('[aria-labelledby="bg-glass-level"] [role="radio"]')
  expect(levels).toHaveLength(3)
  await levels[2]!.trigger('click')
  expect(useAppearanceStore().state.glassLevel).toBe('solid')
  expect(document.documentElement.dataset.glass).toBe('solid')
})
