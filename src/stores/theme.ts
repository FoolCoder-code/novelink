import { defineStore } from 'pinia'
import { ref, watch } from 'vue'

export type ThemeChoice = 'light' | 'dark' | 'system'

const KEY = 'novelink.theme'
const DARK_QUERY = '(prefers-color-scheme: dark)'

// Absent in some test environments (jsdom).
function darkQuery(): MediaQueryList | null {
  return typeof matchMedia === 'function' ? matchMedia(DARK_QUERY) : null
}

function resolve(choice: ThemeChoice): 'light' | 'dark' {
  if (choice !== 'system') return choice
  return darkQuery()?.matches ? 'dark' : 'light'
}

export const useThemeStore = defineStore('theme', () => {
  const choice = ref<ThemeChoice>((localStorage.getItem(KEY) as ThemeChoice) || 'light')

  function apply() {
    document.documentElement.dataset.theme = resolve(choice.value)
  }
  watch(choice, (v) => { localStorage.setItem(KEY, v); apply() }, { immediate: true })
  darkQuery()?.addEventListener('change', () => {
    if (choice.value === 'system') apply()
  })

  return { choice }
})
