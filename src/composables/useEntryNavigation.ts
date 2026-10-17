import type { EntryTab } from '@/components/db/entry/EntryHeader.vue'
import { resolveEntryTab, useEntryTabStore } from '@/stores/entryTab'
import { useSessionStore } from '@/stores/session'

// Builds entry paths that open on the last tab used, so every entry link agrees.
export function useEntryNavigation() {
  const session = useSessionStore()
  const tabs = useEntryTabStore()

  function entryPath(typeId: string, entryId: string, allowed?: readonly EntryTab[]): string {
    const base = `${session.kind === 'group' ? '/group/db' : '/db'}/${typeId}/${entryId}`
    const tab = resolveEntryTab(tabs.tab, allowed)
    return tab === 'profile' ? base : `${base}/${tab}`
  }

  return { entryPath }
}
