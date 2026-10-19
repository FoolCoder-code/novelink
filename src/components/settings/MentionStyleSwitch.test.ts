import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { beforeEach, describe, expect, it } from 'vitest'
import { useLanguageStore } from '@/stores/language'
import { useMentionStyleStore } from '@/stores/mentionStyle'
import MentionStyleSwitch from './MentionStyleSwitch.vue'

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  for (const attr of ['mentionUnderline', 'mentionTint', 'mentionAccent'] as const) {
    delete document.documentElement.dataset[attr]
  }
  setActivePinia(createPinia())
  useLanguageStore()
})

const switches = (w: ReturnType<typeof mount>) => w.findAll('[role="switch"]')

describe('MentionStyleSwitch', () => {
  it('renders three named native switches, underline on by default', () => {
    const w = mount(MentionStyleSwitch)
    expect(switches(w).map((s) => s.attributes('aria-label'))).toEqual([
      '底線 Underline',
      '底色 Tint',
      '強調色 Accent',
    ])
    expect(switches(w).map((s) => s.element.tagName)).toEqual(['BUTTON', 'BUTTON', 'BUTTON'])
    expect(switches(w).map((s) => s.attributes('aria-checked'))).toEqual(['true', 'false', 'false'])
    expect(w.get('#settings-mention-style').text()).toBe('提及樣式 Mention style')
    expect(w.find('.nl-btn--primary').exists()).toBe(false)
  })

  it('toggles each switch on its own and in combination', async () => {
    const w = mount(MentionStyleSwitch)
    const store = useMentionStyleStore()
    await switches(w)[1]!.trigger('click')
    expect(store.effects).toEqual({ underline: true, tint: true, accent: false })
    expect(document.documentElement.dataset.mentionTint).toBe('on')
    await switches(w)[0]!.trigger('click')
    expect(store.effects).toEqual({ underline: false, tint: true, accent: false })
    expect(document.documentElement.dataset.mentionUnderline).toBe('off')
    expect(switches(w)[0]!.attributes('aria-checked')).toBe('false')
    await switches(w)[2]!.trigger('click')
    expect(store.effects).toEqual({ underline: false, tint: true, accent: true })
    expect(switches(w)[2]!.attributes('aria-checked')).toBe('true')
  })

  it('previews the current combination on one sample', async () => {
    const w = mount(MentionStyleSwitch)
    await switches(w)[1]!.trigger('click')
    await switches(w)[2]!.trigger('click')
    await nextTick()
    const sample = w.get('.nl-mention-style__sample')
    expect(sample.attributes('data-mention-underline')).toBe('on')
    expect(sample.attributes('data-mention-tint')).toBe('on')
    expect(sample.attributes('data-mention-accent')).toBe('on')
    expect(sample.findAll('.mt-token')).toHaveLength(3)
    expect(sample.findAll('.mt-token.is-missing')).toHaveLength(1)
  })

  it('shows a plain notice only when all three switches are off, and keeps the switches usable', async () => {
    const w = mount(MentionStyleSwitch)
    expect(w.find('.nl-mention-style__notice').exists()).toBe(false)
    await switches(w)[0]!.trigger('click')
    expect(w.get('.nl-mention-style__notice').text()).toBe('提及將無法區分 Mentions become indistinguishable')
    await switches(w)[1]!.trigger('click')
    expect(w.find('.nl-mention-style__notice').exists()).toBe(false)
    expect(switches(w)[1]!.attributes('aria-checked')).toBe('true')
  })

  it('keeps the broken mention underline when all switches are off', async () => {
    const w = mount(MentionStyleSwitch)
    await switches(w)[0]!.trigger('click')
    expect(w.find('.mt-token.is-missing').exists()).toBe(true)
  })
})
