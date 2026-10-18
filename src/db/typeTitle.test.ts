import { describe, expect, it } from 'vitest'
import { composeLabel } from '@/i18n/language'
import type { EntryType } from '@/api/world'
import { systemTypeTitle } from './typeTitle'

function type(name: string, systemKey: string | null = 'event'): Pick<EntryType, 'name' | 'systemKey'> {
  return { name, systemKey }
}

const bilingual = (zh: string, en: string) => composeLabel(zh, en, 'zh-Hant', 'en')
const primaryOnly = (zh: string, en: string) => composeLabel(zh, en, 'zh-Hant', 'off')
const english = (zh: string, en: string) => composeLabel(zh, en, 'en', 'off')

describe('systemTypeTitle', () => {
  it('shows the localized built-in name while the stored name is the default', () => {
    expect(systemTypeTitle(type('事件'), primaryOnly)).toBe('事件')
    expect(systemTypeTitle(type('Event'), english)).toBe('Event')
  })

  it('shows the localized built-in name with a secondary language', () => {
    expect(systemTypeTitle(type('事件'), bilingual)).toBe('事件 Event')
    expect(systemTypeTitle(type('Event'), bilingual)).toBe('事件 Event')
  })

  it('shows the user name once the type has been renamed', () => {
    expect(systemTypeTitle(type('時間線事件'), bilingual)).toBe('時間線事件')
    expect(systemTypeTitle(type('Story beats'), english)).toBe('Story beats')
  })

  it('shows the stored name for a type without a system key', () => {
    expect(systemTypeTitle(type('事件', null), primaryOnly)).toBe('事件')
    expect(systemTypeTitle(type('角色', null), bilingual)).toBe('角色')
  })
})
