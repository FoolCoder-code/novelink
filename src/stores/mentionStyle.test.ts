import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { useMentionStyleStore } from './mentionStyle'

const ATTRS = ['mentionUnderline', 'mentionTint', 'mentionAccent'] as const

beforeEach(() => {
  localStorage.clear()
  for (const attr of ATTRS) delete document.documentElement.dataset[attr]
  setActivePinia(createPinia())
})

function appliedAttrs() {
  const d = document.documentElement.dataset
  return { underline: d.mentionUnderline, tint: d.mentionTint, accent: d.mentionAccent }
}

it('defaults to underline only and applies it to <html>', () => {
  const store = useMentionStyleStore()
  expect(store.effects).toEqual({ underline: true, tint: false, accent: false })
  expect(appliedAttrs()).toEqual({ underline: 'on', tint: 'off', accent: 'off' })
  expect(localStorage.getItem('novelink.mentionUnderline')).toBe('true')
  expect(localStorage.getItem('novelink.mentionTint')).toBe('false')
  expect(localStorage.getItem('novelink.mentionAccent')).toBe('false')
})

it.each([
  ['underline', { underline: true, tint: false, accent: false }],
  ['tint', { underline: true, tint: true, accent: true }],
  ['accent', { underline: false, tint: false, accent: true }],
])('maps the old single choice %s to the equivalent switches', (legacy, expected) => {
  localStorage.setItem('novelink.mentionStyle', legacy)
  expect(useMentionStyleStore().effects).toEqual(expected)
})

it('falls back to the default when the old value is unknown', () => {
  localStorage.setItem('novelink.mentionStyle', 'neon')
  expect(useMentionStyleStore().effects).toEqual({ underline: true, tint: false, accent: false })
})

it('prefers saved switches over the old value', () => {
  localStorage.setItem('novelink.mentionStyle', 'accent')
  localStorage.setItem('novelink.mentionUnderline', 'true')
  localStorage.setItem('novelink.mentionTint', 'true')
  localStorage.setItem('novelink.mentionAccent', 'false')
  expect(useMentionStyleStore().effects).toEqual({ underline: true, tint: true, accent: false })
})

it('applies each switch on its own and in combination', async () => {
  const store = useMentionStyleStore()
  store.effects.underline = false
  await nextTick()
  expect(appliedAttrs()).toEqual({ underline: 'off', tint: 'off', accent: 'off' })
  store.effects.tint = true
  store.effects.accent = true
  await nextTick()
  expect(appliedAttrs()).toEqual({ underline: 'off', tint: 'on', accent: 'on' })
})

it('persists every change and restores it on the next start', async () => {
  const store = useMentionStyleStore()
  store.effects.tint = true
  store.effects.underline = false
  await nextTick()
  expect(localStorage.getItem('novelink.mentionTint')).toBe('true')
  expect(localStorage.getItem('novelink.mentionUnderline')).toBe('false')

  setActivePinia(createPinia())
  expect(useMentionStyleStore().effects).toEqual({ underline: false, tint: true, accent: false })
})
