import type { SettingsNavItem } from '@/components/settings/SettingsNav.vue'
import { useLabel } from '@/i18n/label'

/** The pages of the group settings. */
export function groupSettingsNav(label: ReturnType<typeof useLabel>): SettingsNavItem[] {
  return [
    { id: 'general', to: '/group/settings/general', label: label('一般', 'General') },
    { id: 'members', to: '/group/settings/members', label: label('成員專案', 'Members') },
    { id: 'calendar', to: '/group/settings/calendar', label: label('曆法', 'Calendar') },
  ]
}
