import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { useLanguageStore } from './language'

beforeEach(() => {
  localStorage.clear()
  document.documentElement.lang = ''
  setActivePinia(createPinia())
})

describe('useLanguageStore', () => {
  it('defaults to zh-Hant primary and secondary off', () => {
    const language = useLanguageStore()
    expect(language.primary).toBe('zh-Hant')
    expect(language.secondary).toBe('off')
    expect(document.documentElement.lang).toBe('zh-Hant')
  })

  it('restores saved choices and ignores unknown values', () => {
    localStorage.setItem('novelink.primaryLanguage', 'en')
    localStorage.setItem('novelink.secondaryLanguage', 'zh-Hant')
    expect(useLanguageStore().primary).toBe('en')
    expect(useLanguageStore().secondary).toBe('zh-Hant')
    setActivePinia(createPinia())
    localStorage.setItem('novelink.primaryLanguage', 'fr')
    localStorage.setItem('novelink.secondaryLanguage', 'fr')
    expect(useLanguageStore().primary).toBe('zh-Hant')
    expect(useLanguageStore().secondary).toBe('off')
  })

  it('setPrimary updates html lang and storage', () => {
    localStorage.clear()
    const language = useLanguageStore()
    language.setPrimary('en')
    expect(document.documentElement.lang).toBe('en')
    expect(localStorage.getItem('novelink.primaryLanguage')).toBe('en')
    language.setPrimary('zh-Hant')
    expect(document.documentElement.lang).toBe('zh-Hant')
  })

  it('setSecondary persists the choice without touching html lang', () => {
    localStorage.clear()
    const language = useLanguageStore()
    language.setSecondary('en')
    expect(language.secondary).toBe('en')
    expect(localStorage.getItem('novelink.secondaryLanguage')).toBe('en')
    expect(document.documentElement.lang).toBe('zh-Hant')
  })
})
