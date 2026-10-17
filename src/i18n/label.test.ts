import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { useLanguageStore } from '@/stores/language'
import { composeLabel, effectiveSecondary } from './language'
import { labelNow, useLabel } from './label'

const ZH = '專案'
const EN = 'Projects'

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
})

function setLanguages(primary: 'zh-Hant' | 'en', secondary: 'off' | 'zh-Hant' | 'en') {
  const language = useLanguageStore()
  language.setPrimary(primary)
  language.setSecondary(secondary)
}

describe('composeLabel', () => {
  it.each([
    ['zh-Hant', 'off', ZH],
    ['en', 'off', EN],
    ['zh-Hant', 'en', `${ZH} ${EN}`],
    ['en', 'zh-Hant', `${EN} ${ZH}`],
    ['zh-Hant', 'zh-Hant', ZH],
    ['en', 'en', EN],
  ] as const)('primary %s, secondary %s', (primary, secondary, expected) => {
    expect(composeLabel(ZH, EN, primary, secondary)).toBe(expected)
  })

  it('treats a secondary equal to the primary as off', () => {
    expect(effectiveSecondary('en', 'en')).toBe('off')
    expect(effectiveSecondary('en', 'zh-Hant')).toBe('zh-Hant')
  })
})

describe('labelNow', () => {
  it('uses the real defaults when nothing is saved: zh-Hant only', () => {
    localStorage.clear()
    expect(labelNow(ZH, EN)).toBe(ZH)
  })

  it.each([
    ['zh-Hant', 'off', ZH],
    ['en', 'off', EN],
    ['zh-Hant', 'en', `${ZH} ${EN}`],
    ['en', 'zh-Hant', `${EN} ${ZH}`],
    ['zh-Hant', 'zh-Hant', ZH],
    ['en', 'en', EN],
  ] as const)('primary %s, secondary %s', (primary, secondary, expected) => {
    setLanguages(primary, secondary)
    expect(labelNow(ZH, EN)).toBe(expected)
  })
})

describe('useLabel', () => {
  it('follows the language store', () => {
    const label = useLabel()
    const language = useLanguageStore()
    language.setPrimary('en')
    language.setSecondary('zh-Hant')
    expect(label(ZH, EN)).toBe(`${EN} ${ZH}`)
    language.setSecondary('off')
    expect(label(ZH, EN)).toBe(EN)
  })
})
