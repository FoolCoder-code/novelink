import { computed } from 'vue'
import { INTERFACE_LEVELS, useSettingsStore, type InterfaceLevel } from '@/stores/settings'

/** What the chosen level leaves out. `tidy` holds from the first reduced level on, `simple` from the second. */
export function useInterfaceLevel() {
  const settings = useSettingsStore()
  const from = (level: InterfaceLevel) => computed(() => INTERFACE_LEVELS.indexOf(settings.interfaceLevel) >= INTERFACE_LEVELS.indexOf(level))
  return {
    /** No technical marks: field kinds, handles, width grips, the badge that says what every field of a lone project says. */
    tidy: from('tidy'),
    /** Only overview, writing and DB; volumes and chapters; empty fields and names for each other step back. */
    simple: from('simple'),
    /** Nothing of names for each other, and no way to the empty fields. */
    minimal: from('minimal'),
  }
}
