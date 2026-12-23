import { describe, expect, it } from 'vitest'
import { groupSettingsNav } from './groupSettingsNav'

describe('groupSettingsNav', () => {
  it('starts with the general page', () => {
    const label = (zh: string, en: string) => `${zh} ${en}`
    expect(groupSettingsNav(label)).toEqual([
      { id: 'general', to: '/group/settings/general', label: '一般 General' },
      { id: 'members', to: '/group/settings/members', label: '成員專案 Members' },
      { id: 'calendar', to: '/group/settings/calendar', label: '曆法 Calendar' },
    ])
  })
})
