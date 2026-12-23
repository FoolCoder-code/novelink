import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import { setSetting } from '@/api/registry'
import WordCountSettings from './WordCountSettings.vue'

vi.mock('@/api/registry')

it('counts an English word as one with punctuation, and by letter once switched on', async () => {
  const pinia = createPinia()
  setActivePinia(pinia)
  const w = mount(WordCountSettings, { global: { plugins: [pinia] } })
  const sum = () => w.get('.nl-word-count__example strong').text()
  expect([w.get('[role="switch"]').attributes('aria-checked'), sum()]).toEqual(['false', '8'])
  await w.get('[role="switch"]').trigger('click')
  await flushPromises()
  expect([w.get('[role="switch"]').attributes('aria-checked'), sum()]).toEqual(['true', '16'])
  expect(setSetting).toHaveBeenCalledWith('countLettersWithPunctuation', 'true')
})
