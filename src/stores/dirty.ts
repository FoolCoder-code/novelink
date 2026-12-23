import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

export interface DirtySource {
  save: () => Promise<void>
  discard: () => void
}

export type DirtyChoice = 'save' | 'discard' | 'cancel'

type Entry = DirtySource & { dirty: boolean }

export const useDirtyStore = defineStore('dirty', () => {
  const sources = ref(new Map<string, Entry>())
  const pending = ref<{ resolve: (choice: DirtyChoice) => void } | null>(null)
  const confirmOpen = ref(false)
  let shared: Promise<boolean> | null = null

  const isDirty = computed(() => [...sources.value.values()].some((s) => s.dirty))
  const dirtyIds = computed(() =>
    [...sources.value].filter(([, s]) => s.dirty).map(([id]) => id),
  )

  function register(id: string, source: DirtySource) {
    sources.value.set(id, { ...source, dirty: false })
  }

  function unregister(id: string) {
    sources.value.delete(id)
  }

  function setDirty(id: string, dirty: boolean) {
    const entry = sources.value.get(id)
    if (entry) entry.dirty = dirty
  }

  function answer(choice: DirtyChoice) {
    pending.value?.resolve(choice)
  }

  async function settle(choice: DirtyChoice): Promise<boolean> {
    confirmOpen.value = false
    pending.value = null
    if (choice === 'cancel') return false
    try {
      for (const id of dirtyIds.value) {
        const entry = sources.value.get(id)
        if (!entry) continue
        if (choice === 'save') await entry.save()
        else entry.discard()
        entry.dirty = false
      }
      return true
    } catch {
      return false
    }
  }

  function confirmDiscard(): Promise<boolean> {
    if (!isDirty.value) return Promise.resolve(true)
    if (!shared) {
      const choice = new Promise<DirtyChoice>((resolve) => {
        pending.value = { resolve }
      })
      confirmOpen.value = true
      shared = choice.then(settle).finally(() => {
        shared = null
      })
    }
    return shared
  }

  /** Saves what is not saved yet, as the save button of its page does. A failure keeps the rest and has told why. */
  const saveAll = () => settle('save')

  return {
    sources,
    pending,
    confirmOpen,
    isDirty,
    dirtyIds,
    register,
    unregister,
    setDirty,
    answer,
    confirmDiscard,
    saveAll,
  }
})
