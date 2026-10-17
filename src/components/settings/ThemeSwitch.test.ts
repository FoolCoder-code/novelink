import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { beforeEach, describe, expect, it } from 'vitest'
import { useLanguageStore } from '@/stores/language'
import { useThemeStore } from '@/stores/theme'
import ThemeSwitch from './ThemeSwitch.vue'

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  delete document.documentElement.dataset.theme
  setActivePinia(createPinia())
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia
})

const radios = (w: ReturnType<typeof mount>) => w.findAll('[role="radio"]')

describe('ThemeSwitch', () => {
  it('renders three bilingual options with the current one checked', () => {
    const w = mount(ThemeSwitch)
    const labels = radios(w).map((r) => r.text())
    expect(labels).toEqual(['淺色 Light', '深色 Dark', '跟隨系統 System'])
    expect(w.get('[role="radiogroup"]').attributes('aria-labelledby')).toBe('settings-appearance')
    expect(radios(w)[0]!.attributes('aria-checked')).toBe('true')
    expect(radios(w)[1]!.attributes('aria-checked')).toBe('false')
    expect(w.find('.nl-btn--primary').exists()).toBe(false)
  })

  it('names the group with a visually hidden heading instead of a visible one', () => {
    const w = mount(ThemeSwitch)
    expect(w.find('.nl-appearance__heading').exists()).toBe(false)
    const heading = w.get('#settings-appearance')
    expect(heading.classes()).toContain('nl-appearance__sr')
    expect(heading.text()).toBe('外觀 Appearance')
  })

  it('selecting an option changes the store and <html> immediately', async () => {
    const w = mount(ThemeSwitch)
    const theme = useThemeStore()
    await radios(w)[1]!.trigger('click')
    expect(theme.choice).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(radios(w)[1]!.attributes('aria-checked')).toBe('true')
    await radios(w)[2]!.trigger('click')
    expect(theme.choice).toBe('system')
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('arrow keys move the selection and wrap around', async () => {
    const w = mount(ThemeSwitch)
    const theme = useThemeStore()
    await radios(w)[0]!.trigger('keydown', { key: 'ArrowRight' })
    expect(theme.choice).toBe('dark')
    await radios(w)[1]!.trigger('keydown', { key: 'ArrowDown' })
    expect(theme.choice).toBe('system')
    await radios(w)[2]!.trigger('keydown', { key: 'ArrowRight' })
    expect(theme.choice).toBe('light')
    await radios(w)[0]!.trigger('keydown', { key: 'ArrowLeft' })
    expect(theme.choice).toBe('system')
    expect(radios(w)[2]!.attributes('tabindex')).toBe('0')
    expect(radios(w)[0]!.attributes('tabindex')).toBe('-1')
  })

  it('switches its labels when the language store changes', async () => {
    const w = mount(ThemeSwitch)
    const language = useLanguageStore()
    language.setPrimary('en')
    language.setSecondary('off')
    await nextTick()
    expect(radios(w).map((r) => r.text())).toEqual(['Light', 'Dark', 'System'])
  })
})
