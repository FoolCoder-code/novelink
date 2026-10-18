import { defineStore } from 'pinia'
import { ref } from 'vue'
import { getSetting, setSetting } from '@/api/registry'
import { useToastStore } from '@/stores/toast'

export const SORT_KEYS = ['name', 'mentions', 'updated', 'created'] as const
export const VIEW_KEYS = ['list', 'grid', 'table'] as const

export type SortKey = (typeof SORT_KEYS)[number]
export type ViewKey = (typeof VIEW_KEYS)[number]

/** `none`, `source`, or a list slot id. */
export interface ViewPrefs {
  group: string
  sort: SortKey
  view: ViewKey
}

export const DEFAULT_VIEW_PREFS: ViewPrefs = { group: 'none', sort: 'name', view: 'list' }

export function prefsKey(scopeId: string, typeId: string): string {
  return `dbView.${scopeId}.${typeId}`
}

function pick<T extends string>(options: readonly T[], value: unknown, fallback: T): T {
  return (options as readonly unknown[]).includes(value) ? (value as T) : fallback
}

/** Saved values are JSON text. Each field that is not known falls back to its default. */
export function parseViewPrefs(raw: string | null | undefined): ViewPrefs {
  try {
    const value: unknown = JSON.parse(raw ?? 'null')
    if (typeof value !== 'object' || value === null) return { ...DEFAULT_VIEW_PREFS }
    const saved = value as Record<string, unknown>
    const group = typeof saved.group === 'string' && saved.group !== '' ? saved.group : DEFAULT_VIEW_PREFS.group
    return {
      group,
      sort: pick(SORT_KEYS, saved.sort, DEFAULT_VIEW_PREFS.sort),
      view: pick(VIEW_KEYS, saved.view, DEFAULT_VIEW_PREFS.view),
    }
  } catch {
    return { ...DEFAULT_VIEW_PREFS }
  }
}

/** Group, sort and view per project or group and entry type, saved in app.db. */
export const useDbViewPrefsStore = defineStore('dbViewPrefs', () => {
  const toast = useToastStore()
  const byKey = ref<Record<string, ViewPrefs>>({})

  function prefsFor(scopeId: string, typeId: string): ViewPrefs {
    return byKey.value[prefsKey(scopeId, typeId)] ?? DEFAULT_VIEW_PREFS
  }

  /** A read that finishes after the user chose something leaves that choice in place. */
  async function load(scopeId: string, typeId: string) {
    const key = prefsKey(scopeId, typeId)
    if (key in byKey.value) return
    let saved = DEFAULT_VIEW_PREFS
    try {
      saved = parseViewPrefs(await getSetting(key))
    } catch {
      saved = { ...DEFAULT_VIEW_PREFS }
    }
    if (!(key in byKey.value)) byKey.value = { ...byKey.value, [key]: saved }
  }

  /** The new value shows at once and stays if the write fails; the toast says why it was not saved. */
  async function update(scopeId: string, typeId: string, patch: Partial<ViewPrefs>) {
    const key = prefsKey(scopeId, typeId)
    const next = { ...prefsFor(scopeId, typeId), ...patch }
    byKey.value = { ...byKey.value, [key]: next }
    try {
      await setSetting(key, JSON.stringify(next))
    } catch (error) {
      toast.pushError(error)
    }
  }

  return { prefsFor, load, update }
})
