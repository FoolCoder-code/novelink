import { computed } from 'vue'
import { useSettingsStore } from '@/stores/settings'
import { useToastStore } from '@/stores/toast'

/** Whether the status bar shows over focus mode, as the setting says. The saved mark alone is no message. */
export function useFocusStatusShown() {
  const settings = useSettingsStore()
  const toast = useToastStore()
  return computed(() => settings.focusStatusBar === 'always' || (settings.focusStatusBar === 'message' && toast.current !== null))
}
