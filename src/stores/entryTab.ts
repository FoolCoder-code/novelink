import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { EntryTab } from '@/components/db/entry/EntryHeader.vue'

export const ENTRY_TABS: readonly EntryTab[] = ['profile', 'relations', 'appearances']

// Falls back to Profile when the remembered tab is not offered for the entry.
export function resolveEntryTab(tab: EntryTab, allowed: readonly EntryTab[] = ENTRY_TABS): EntryTab {
  return allowed.includes(tab) ? tab : 'profile'
}

export const useEntryTabStore = defineStore('entryTab', () => {
  const tab = ref<EntryTab>('profile')

  function remember(next: EntryTab) {
    tab.value = next
  }

  return { tab, remember }
})
