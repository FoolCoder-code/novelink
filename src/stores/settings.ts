import { defineStore } from 'pinia'
import { ref } from 'vue'
import { getSetting, setSetting } from '@/api/registry'
import { useToastStore } from '@/stores/toast'

const INSPECTOR_KEY = 'inspectorPersistent'

function parseBoolean(raw: unknown): boolean {
  if (typeof raw !== 'string') return false
  try {
    return JSON.parse(raw) === true
  } catch {
    return false
  }
}

/** App-level settings kept in the registry. */
export const useSettingsStore = defineStore('settings', () => {
  const inspectorPersistent = ref(false)

  async function load() {
    try {
      inspectorPersistent.value = parseBoolean(await getSetting(INSPECTOR_KEY))
    } catch {
      inspectorPersistent.value = false
    }
  }

  async function setInspectorPersistent(value: boolean) {
    const previous = inspectorPersistent.value
    inspectorPersistent.value = value
    try {
      await setSetting(INSPECTOR_KEY, JSON.stringify(value))
    } catch (error) {
      inspectorPersistent.value = previous
      useToastStore().pushError(error)
    }
  }

  return { inspectorPersistent, load, setInspectorPersistent }
})
