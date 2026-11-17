import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import { useLanguageStore } from '@/stores/language'
import LanguageSwitch from './LanguageSwitch.vue'

beforeEach(() => {
  localStorage.clear()
  document.documentElement.lang = ''
  setActivePinia(createPinia())
})

const select = (w: ReturnType<typeof mount>, id: string) => w.get<HTMLSelectElement>(`#${id}`)
const optionTexts = (w: ReturnType<typeof mount>, id: string) =>
  select(w, id).findAll('option').map((o) => o.text())

describe('LanguageSwitch', () => {
  it('uses the real defaults: zh-Hant primary, secondary disabled', () => {
    const w = mount(LanguageSwitch)
    expect(w.get('label[for="language-primary"]').text()).toBe('主要語言')
    expect(select(w, 'language-primary').element.value).toBe('zh-Hant')
    expect(select(w, 'language-secondary').element.value).toBe('off')
    expect(w.find('[data-ui="button:primary"]').exists()).toBe(false)
  })

  it('lists Disabled first and omits the current primary from the secondary menu', async () => {
    const w = mount(LanguageSwitch)
    expect(optionTexts(w, 'language-secondary')).toEqual(['停用', '英文'])
    await select(w, 'language-primary').setValue('en')
    expect(optionTexts(w, 'language-secondary')).toEqual(['Disabled', 'Traditional Chinese'])
  })

  it('shows both languages in its own labels when a secondary is active', async () => {
    const language = useLanguageStore()
    language.setSecondary('en')
    const w = mount(LanguageSwitch)
    expect(w.get('label[for="language-primary"]').text()).toBe('主要語言 Primary language')
    expect(w.get('label[for="language-secondary"]').text()).toBe('次要語言 Secondary language')
    expect(optionTexts(w, 'language-secondary')[0]).toBe('停用 Disabled')
  })

  it('changing primary updates the store and html lang', async () => {
    const w = mount(LanguageSwitch)
    const language = useLanguageStore()
    await select(w, 'language-primary').setValue('en')
    expect(language.primary).toBe('en')
    expect(document.documentElement.lang).toBe('en')
    expect(localStorage.getItem('novelink.primaryLanguage')).toBe('en')
  })

  it('changing secondary updates the store and storage', async () => {
    const w = mount(LanguageSwitch)
    const language = useLanguageStore()
    await select(w, 'language-secondary').setValue('en')
    expect(language.secondary).toBe('en')
    expect(localStorage.getItem('novelink.secondaryLanguage')).toBe('en')
    await select(w, 'language-secondary').setValue('off')
    expect(language.secondary).toBe('off')
  })

  it('shows the secondary as disabled when it equals the primary', async () => {
    const language = useLanguageStore()
    language.setSecondary('en')
    language.setPrimary('en')
    const w = mount(LanguageSwitch)
    expect(select(w, 'language-secondary').element.value).toBe('off')
  })
})
