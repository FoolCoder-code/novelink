import { defineStore } from 'pinia'
import { ref } from 'vue'
import { getSetting, setSetting } from '@/api/registry'
import { useToastStore } from '@/stores/toast'

/** The app.db key of a project's sync setting. */
export function syncKey(scopeId: string): string {
  return `timelineSync.${scopeId}`
}

/** Saved values are JSON text. Anything that is not a boolean reads as on. */
export function parseSyncPref(raw: string | null | undefined): boolean {
  try {
    const value: unknown = JSON.parse(raw ?? 'null')
    return typeof value === 'boolean' ? value : true
  } catch {
    return true
  }
}

/** Whether the timeline blocks pan together, per project, saved in app.db. */
export const useTimelineSyncStore = defineStore('timelineSync', () => {
  const toast = useToastStore()
  const byScope = ref<Record<string, boolean>>({})

  function enabledFor(scopeId: string): boolean {
    return byScope.value[scopeId] ?? true
  }

  /** A read that finishes after the user chose a value leaves that value in place. */
  async function load(scopeId: string) {
    if (scopeId in byScope.value) return
    let saved = true
    try {
      saved = parseSyncPref(await getSetting(syncKey(scopeId)))
    } catch {
      saved = true
    }
    if (!(scopeId in byScope.value)) byScope.value = { ...byScope.value, [scopeId]: saved }
  }

  /** The new value shows at once and stays if the write fails; the toast says why it was not saved. */
  async function set(scopeId: string, value: boolean) {
    byScope.value = { ...byScope.value, [scopeId]: value }
    try {
      await setSetting(syncKey(scopeId), JSON.stringify(value))
    } catch (error) {
      toast.pushError(error)
    }
  }

  return { enabledFor, load, set }
})
