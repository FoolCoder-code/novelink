import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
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
  delete document.documentElement.dataset.mentionStyle
  setActivePinia(createPinia())
  useLanguageStore()
})

const radios = (w: ReturnType<typeof mount>) => w.findAll('[role="radio"]')

function readVueFile(): string {
  return readFileSync(resolve(process.cwd(), 'src/components/settings/MentionStyleSwitch.vue'), 'utf8')
}

function readVueRule(selector: string): string {
  const css = readVueFile()
  const start = css.indexOf(`${selector} {`)
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start))
}

describe('MentionStyleSwitch', () => {
  it('renders three named radios in a labelled radiogroup, with the default checked', () => {
    const w = mount(MentionStyleSwitch)
    expect(radios(w).map((r) => r.find('.nl-mention-style__name').text())).toEqual([
      '僅底線 Underline',
      '底色 Tint',
      '強調色 Accent',
    ])
    expect(w.get('[role="radiogroup"]').attributes('aria-labelledby')).toBe('settings-mention-style')
    expect(w.get('#settings-mention-style').text()).toBe('提及樣式 Mention style')
    expect(radios(w)[0]!.attributes('aria-checked')).toBe('true')
    expect(radios(w)[1]!.attributes('aria-checked')).toBe('false')
    expect(w.find('.nl-btn--primary').exists()).toBe(false)
  })

  it('selecting an option applies it to <html> immediately', async () => {
    const w = mount(MentionStyleSwitch)
    const store = useMentionStyleStore()
    await radios(w)[1]!.trigger('click')
    expect(store.choice).toBe('tint')
    expect(document.documentElement.dataset.mentionStyle).toBe('tint')
    expect(radios(w)[1]!.attributes('aria-checked')).toBe('true')
    expect(radios(w)[0]!.attributes('aria-checked')).toBe('false')
  })

  it('arrow keys move the selection and wrap around', async () => {
    const w = mount(MentionStyleSwitch)
    const store = useMentionStyleStore()
    await radios(w)[0]!.trigger('keydown', { key: 'ArrowRight' })
    expect(store.choice).toBe('tint')
    await radios(w)[1]!.trigger('keydown', { key: 'ArrowDown' })
    expect(store.choice).toBe('accent')
    await radios(w)[2]!.trigger('keydown', { key: 'ArrowRight' })
    expect(store.choice).toBe('underline')
    await radios(w)[0]!.trigger('keydown', { key: 'ArrowLeft' })
    expect(store.choice).toBe('accent')
    await radios(w)[2]!.trigger('keydown', { key: 'ArrowUp' })
    expect(store.choice).toBe('tint')
  })

  it('moves focus to the newly selected radio', async () => {
    const w = mount(MentionStyleSwitch, { attachTo: document.body })
    await radios(w)[0]!.trigger('keydown', { key: 'ArrowRight' })
    await nextTick()
    expect(document.activeElement).toBe(radios(w)[1]!.element)
    w.unmount()
  })

  it('names each radio by its short label, not the preview sentence', () => {
    const w = mount(MentionStyleSwitch)
    for (const radio of radios(w)) {
      const id = radio.attributes('aria-labelledby')!
      expect(w.get(`#${id}`).classes()).toContain('nl-mention-style__name')
      expect(w.get(`#${id}`).text()).toBe(radio.find('.nl-mention-style__name').text())
    }
  })

  it('keeps the roving tabindex on the checked option', async () => {
    const w = mount(MentionStyleSwitch)
    await radios(w)[2]!.trigger('click')
    expect(radios(w).map((r) => r.attributes('tabindex'))).toEqual(['-1', '-1', '0'])
  })

  it('renders each option preview in its own style, whatever the selected style is', async () => {
    const w = mount(MentionStyleSwitch)
    useMentionStyleStore().choice = 'accent'
    await nextTick()
    const samples = w.findAll('.nl-mention-style__sample')
    expect(samples.map((s) => s.attributes('data-mention-style'))).toEqual(['underline', 'tint', 'accent'])
    for (const sample of samples) {
      expect(sample.findAll('.mt-token')).toHaveLength(3)
      expect(sample.findAll('.mt-token.is-missing')).toHaveLength(1)
    }
  })

  it('shows the focus ring and honours reduced motion', () => {
    expect(readVueRule('.nl-mention-style__option:focus-visible')).toMatch(
      /outline:\s*2px solid var\(--focus-ring\)/,
    )
    expect(readVueFile()).toMatch(/prefers-reduced-motion: reduce\) \{[\s\S]*transition:\s*none/)
  })
})
