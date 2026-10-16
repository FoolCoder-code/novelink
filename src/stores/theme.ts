import { defineStore } from 'pinia'
import { ref, watch } from 'vue'

export type ThemeChoice = 'light' | 'dark' | 'system'

const KEY = 'novelink.theme'

function resolve(choice: ThemeChoice): 'light' | 'dark' {
  if (choice !== 'system') return choice
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export const useThemeStore = defineStore('theme', () => {
  const choice = ref<ThemeChoice>((localStorage.getItem(KEY) as ThemeChoice) || 'light')

  function apply() {
    document.documentElement.dataset.theme = resolve(choice.value)
  }
  watch(choice, (v) => { localStorage.setItem(KEY, v); apply() }, { immediate: true })
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (choice.value === 'system') apply()
  })

  return { choice }
})
