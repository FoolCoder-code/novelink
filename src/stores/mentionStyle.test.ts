import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { useMentionStyleStore } from './mentionStyle'

beforeEach(() => {
  localStorage.clear()
  delete document.documentElement.dataset.mentionStyle
  setActivePinia(createPinia())
})

it('defaults to the underline style and applies it to <html>', () => {
  const store = useMentionStyleStore()
  expect(store.choice).toBe('underline')
  expect(document.documentElement.dataset.mentionStyle).toBe('underline')
  expect(localStorage.getItem('novelink.mentionStyle')).toBe('underline')
})

it('applies the saved style as soon as the store is created', () => {
  localStorage.setItem('novelink.mentionStyle', 'tint')
  useMentionStyleStore()
  expect(document.documentElement.dataset.mentionStyle).toBe('tint')
})

it('falls back to the default when the saved value is unknown', () => {
  localStorage.setItem('novelink.mentionStyle', 'neon')
  const store = useMentionStyleStore()
  expect(store.choice).toBe('underline')
  expect(document.documentElement.dataset.mentionStyle).toBe('underline')
})

it('persists and applies every change', async () => {
  const store = useMentionStyleStore()
  store.choice = 'accent'
  await nextTick()
  expect(document.documentElement.dataset.mentionStyle).toBe('accent')
  expect(localStorage.getItem('novelink.mentionStyle')).toBe('accent')
})
