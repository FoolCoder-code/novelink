import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { FONT_SCALES, scaleOf, useFontSizeStore } from './fontSize'

beforeEach(() => {
  localStorage.clear()
  document.documentElement.style.removeProperty('--ui-scale')
  setActivePinia(createPinia())
})

it('defaults to 100% and publishes it as --ui-scale on <html>', () => {
  const store = useFontSizeStore()
  expect(store.choice).toBe('default')
  expect(document.documentElement.style.getPropertyValue('--ui-scale')).toBe('1')
  expect(localStorage.getItem('novelink.fontScale')).toBe('default')
})

it('has five steps from 90% to 150%', () => {
  expect(FONT_SCALES.map((step) => step.scale)).toEqual([0.9, 1, 1.125, 1.25, 1.5])
  expect(scaleOf('extraLarge')).toBe(1.5)
})

it('applies the saved step as soon as the store is created', () => {
  localStorage.setItem('novelink.fontScale', 'large')
  useFontSizeStore()
  expect(document.documentElement.style.getPropertyValue('--ui-scale')).toBe('1.25')
})

it('falls back to the default when the saved value is unknown', () => {
  localStorage.setItem('novelink.fontScale', '2x')
  const store = useFontSizeStore()
  expect(store.choice).toBe('default')
  expect(document.documentElement.style.getPropertyValue('--ui-scale')).toBe('1')
})

it('persists and applies every change', async () => {
  const store = useFontSizeStore()
  store.choice = 'small'
  await nextTick()
  expect(document.documentElement.style.getPropertyValue('--ui-scale')).toBe('0.9')
  expect(localStorage.getItem('novelink.fontScale')).toBe('small')
})
