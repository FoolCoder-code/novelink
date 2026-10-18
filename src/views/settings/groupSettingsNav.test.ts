import { describe, expect, it } from 'vitest'
import { groupSettingsNav } from './groupSettingsNav'

describe('groupSettingsNav', () => {
  it('lists the calendar, general and members pages in order', () => {
    const label = (zh: string, en: string) => `${zh} ${en}`
    expect(groupSettingsNav(label)).toEqual([
      { id: 'calendar', to: '/group/settings', label: '曆法 Calendar' },
      { id: 'general', to: '/group/settings/general', label: '一般 General' },
      { id: 'members', to: '/group/settings/members', label: '成員專案 Members' },
    ])
  })
})
