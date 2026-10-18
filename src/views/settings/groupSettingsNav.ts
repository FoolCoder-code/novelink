import { useLabel } from '@/i18n/label'
import type { SettingsNavItem } from '@/components/settings/SettingsLayout.vue'

/** The group settings sub-nav. The calendar page keeps its own route. */
export function groupSettingsNav(label: ReturnType<typeof useLabel>): SettingsNavItem[] {
  return [
    { id: 'calendar', to: '/group/settings', label: label('曆法', 'Calendar') },
    { id: 'general', to: '/group/settings/general', label: label('一般', 'General') },
    { id: 'members', to: '/group/settings/members', label: label('成員專案', 'Members') },
  ]
}
