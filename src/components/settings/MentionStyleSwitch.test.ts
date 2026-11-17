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
const on = (w: ReturnType<typeof mount>, i: number) => (switches(w)[i]!.element as HTMLInputElement).checked
const flip = (w: ReturnType<typeof mount>, i: number) => switches(w)[i]!.setValue(!on(w, i))

describe('MentionStyleSwitch', () => {
  it('renders three named native switches, underline on by default', () => {
    const w = mount(MentionStyleSwitch)
    expect(switches(w).map((s) => w.get(`label[for="${s.attributes('id')}"]`).text())).toEqual([
      '底線 Underline',
      '底色 Tint',
      '強調色 Accent',
    ])
    expect(switches(w).map((s) => s.element.tagName)).toEqual(['INPUT', 'INPUT', 'INPUT'])
    expect([0, 1, 2].map((i) => on(w, i))).toEqual([true, false, false])
    expect(w.get('#settings-mention-style').text()).toBe('提及樣式 Mention style')
    expect(w.find('.nl-btn--primary').exists()).toBe(false)
  })

  it('toggles each switch on its own and in combination', async () => {
    const w = mount(MentionStyleSwitch)
    const store = useMentionStyleStore()
    await flip(w, 1)
    expect(store.effects).toEqual({ underline: true, tint: true, accent: false })
    expect(document.documentElement.dataset.mentionTint).toBe('on')
    await flip(w, 0)
    expect(store.effects).toEqual({ underline: false, tint: true, accent: false })
    expect(document.documentElement.dataset.mentionUnderline).toBe('off')
    expect(on(w, 0)).toBe(false)
    await flip(w, 2)
    expect(store.effects).toEqual({ underline: false, tint: true, accent: true })
    expect(on(w, 2)).toBe(true)
  })

  it('previews the current combination on one sample', async () => {
    const w = mount(MentionStyleSwitch)
    await flip(w, 1)
    await flip(w, 2)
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
    await flip(w, 0)
    expect(w.get('.nl-mention-style__notice').text()).toBe('提及將無法區分 Mentions become indistinguishable')
    await flip(w, 1)
    expect(w.find('.nl-mention-style__notice').exists()).toBe(false)
    expect(on(w, 1)).toBe(true)
  })

  it('keeps the broken mention underline when all switches are off', async () => {
    const w = mount(MentionStyleSwitch)
    await flip(w, 0)
    expect(w.find('.mt-token.is-missing').exists()).toBe(true)
  })
})
