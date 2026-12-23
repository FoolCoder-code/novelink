import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import { getBackground, setBackground } from '@/api/background'
import { pickPicture } from '@/api/dialog'
import { useAppearanceStore } from '@/stores/appearance'
import BackgroundSettings from './BackgroundSettings.vue'

vi.mock('@/api/background')
vi.mock('@/api/dialog')

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  setActivePinia(createPinia())
})

it('switches the background mode and shows that mode\'s own options', async () => {
  const wrapper = mount(BackgroundSettings)
  expect(wrapper.text()).toContain('Dot size')
  const radios = wrapper.findAll('.nl-bg__modes [role="radio"]')
  expect(radios).toHaveLength(5)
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

it('asks for a picture first, and then offers its opacity and blur but no motion', async () => {
  vi.mocked(pickPicture).mockResolvedValue('/a.png')
  vi.mocked(getBackground).mockResolvedValue(new Blob(['x']))
  URL.createObjectURL = () => 'blob:1'
  const wrapper = mount(BackgroundSettings)
  await wrapper.findAll('.nl-bg__modes [role="radio"]')[4]!.trigger('click')
  expect(wrapper.find('input[type="range"]').exists()).toBe(false)
  await wrapper.get('.nl-bg__picture button').trigger('click')
  await flushPromises()
  expect(setBackground).toHaveBeenCalledWith('/a.png')
  expect(wrapper.get('.nl-bg__thumb').attributes('src')).toBe('blob:1')
  expect(wrapper.findAll('.nl-bg__range').map((r) => r.text().split(' ')[0])).toEqual(['不透明度', '模糊度'])
  expect(wrapper.find('#bg-animate').exists()).toBe(false)
  await wrapper.findAll('input[type="range"]')[1]!.setValue('12')
  expect(document.documentElement.style.getPropertyValue('--bg-blur')).toBe('12px')
})

it('changes nothing when the picture dialog is cancelled', async () => {
  vi.mocked(pickPicture).mockResolvedValue(null)
  vi.mocked(setBackground).mockClear()
  const wrapper = mount(BackgroundSettings)
  await wrapper.findAll('.nl-bg__modes [role="radio"]')[4]!.trigger('click')
  await wrapper.get('.nl-bg__picture button').trigger('click')
  await flushPromises()
  expect(setBackground).not.toHaveBeenCalled()
})
