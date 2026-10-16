import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { useThemeStore } from './theme'

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia
})

it('applies the chosen theme to <html>', async () => {
  const t = useThemeStore()
  t.choice = 'dark'
  await nextTick()
  expect(document.documentElement.dataset.theme).toBe('dark')
})
