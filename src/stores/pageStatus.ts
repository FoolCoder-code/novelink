import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

/**
 * Text the open page shows in the status bar, one string per item. A page sets it while it is open
 * and clears it when it unmounts.
 */
export const usePageStatusStore = defineStore('pageStatus', () => {
  const items = ref<string[]>([])
  const statusItems = computed(() =>
    items.value.map((text, index) => ({ id: String(index), label: text, value: '' })),
  )

  function setItems(next: string[]) {
    items.value = [...next]
  }

  function clear() {
    items.value = []
  }

  return { items, statusItems, setItems, clear }
})
