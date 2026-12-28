import type { SettingsNavItem } from '@/components/settings/SettingsNav.vue'
import { useLabel } from '@/i18n/label'

/** The pages of the project settings. */
export function projectSettingsNav(label: ReturnType<typeof useLabel>): SettingsNavItem[] {
  return [
    { id: 'general', to: '/settings/project/general', label: label('一般', 'General') },
    { id: 'metadata', to: '/settings/project/metadata', label: label('中繼資料', 'Metadata') },
    { id: 'calendar', to: '/settings/project/calendar', label: label('曆法', 'Calendar') },
    { id: 'location', to: '/settings/project/location', label: label('群組與位置', 'Group and location') },
    { id: 'export', to: '/settings/project/export', label: label('別名與匯出', 'Aliases and export') },
    { id: 'danger', to: '/settings/project/danger', label: label('危險區', 'Danger zone') },
  ]
}
