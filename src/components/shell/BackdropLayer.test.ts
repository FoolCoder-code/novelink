import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAppearanceStore } from '@/stores/appearance'
import BackdropLayer from './BackdropLayer.vue'

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
  // jsdom has no canvas; the layer skips drawing when there is no context.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => vi.restoreAllMocks())

it('shows one canvas for the chosen mode and none for "none"', async () => {
  const a = useAppearanceStore()
  const wrapper = mount(BackdropLayer)
  expect(wrapper.find('canvas').classes()).toContain('nl-backdrop--grain')
  a.state.mode = 'contour'
  await flushPromises()
  expect(wrapper.find('canvas').classes()).toContain('nl-backdrop--contour')
  a.state.mode = 'none'
  await flushPromises()
  expect(wrapper.find('canvas').exists()).toBe(false)
})

it('requests no animation frame until motion is switched on', async () => {
  const raf = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1)
  const a = useAppearanceStore()
  mount(BackdropLayer)
  await flushPromises()
  expect(raf).not.toHaveBeenCalled()
  a.state.animate = true
  await flushPromises()
  expect(raf).toHaveBeenCalled()
})

it('puts the pointer position on the layer only, so a move does not restyle the page', async () => {
  const wrapper = mount(BackdropLayer)
  await flushPromises()
  window.dispatchEvent(new MouseEvent('pointermove', { clientX: 30, clientY: 40 }))
  const own = (wrapper.find('canvas').element as HTMLCanvasElement).style
  expect([own.getPropertyValue('--mx'), own.getPropertyValue('--my')]).toEqual(['30px', '40px'])
  expect(document.documentElement.style.getPropertyValue('--mx')).toBe('')
})
