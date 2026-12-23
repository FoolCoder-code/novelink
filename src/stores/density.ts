import { defineStore } from 'pinia'
import { ref, watch } from 'vue'

export type Density = 'compact' | 'comfortable'

const KEY = 'novelink.density'

/** How much air the interface has. The sizes are in `tokens.css`; this only names the set in use. Kept per machine, like the theme. */
export const useDensityStore = defineStore('density', () => {
  const choice = ref<Density>(localStorage.getItem(KEY) === 'comfortable' ? 'comfortable' : 'compact')
  watch(choice, (value) => {
    localStorage.setItem(KEY, value)
    document.documentElement.dataset.density = value
  }, { immediate: true })
  return { choice }
})
