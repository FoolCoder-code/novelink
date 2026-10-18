import { defineStore } from 'pinia'
import { ref } from 'vue'
import { getTypeHealth, type TypeHealth } from '@/api/world'
import { labelNow } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'

const NONE: TypeHealth = { missingTypeEntries: [], total: 0 }

function missingTypeWarning(total: number): string {
  return labelNow(
    `${total} 個條目的類型已不存在(可能因群組刪除了類型),請重新指定類型或刪除`,
    `${total} entries use a type that no longer exists (a group type may have been deleted). Reassign their type or delete them.`,
  )
}

/** Entries whose type is gone. Each session open checks once; a stale result from an older session is dropped. */
export const useTypeHealthStore = defineStore('typeHealth', () => {
  const health = ref<TypeHealth>(NONE)
  const toast = useToastStore()
  let generation = 0

  async function load(): Promise<TypeHealth | null> {
    const gen = generation
    try {
      const next = await getTypeHealth()
      if (gen !== generation) return null
      health.value = next
      return next
    } catch (e) {
      if (gen === generation) toast.pushError(e)
      return null
    }
  }

  /** Reads the result without a message, for the sidebar and the unknown-type page. */
  async function refresh(): Promise<void> {
    await load()
  }

  /** Called once per project session open. Warns once when any entry has a missing type. */
  async function checkOnOpen(): Promise<void> {
    reset()
    const next = await load()
    if (next && next.total > 0) toast.push(missingTypeWarning(next.total), 'error')
  }

  function reset() {
    generation += 1
    health.value = NONE
  }

  return { health, refresh, checkOnOpen, reset }
})
