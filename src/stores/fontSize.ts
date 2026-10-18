import { defineStore } from 'pinia'
import { ref, watch } from 'vue'

export const FONT_SCALES = [
  { key: 'small', scale: 0.9 },
  { key: 'default', scale: 1 },
  { key: 'medium', scale: 1.125 },
  { key: 'large', scale: 1.25 },
  { key: 'extraLarge', scale: 1.5 },
] as const

export type FontScaleKey = (typeof FONT_SCALES)[number]['key']

const KEY = 'novelink.fontScale'
const DEFAULT_KEY: FontScaleKey = 'default'

export function scaleOf(key: FontScaleKey): number {
  return FONT_SCALES.find((step) => step.key === key)!.scale
}

function isFontScaleKey(value: unknown): value is FontScaleKey {
  return FONT_SCALES.some((step) => step.key === value)
}

/** Whole-UI scale, published as --ui-scale; base.css applies the zoom and sizes the root. Persisted like the theme. */
export const useFontSizeStore = defineStore('fontSize', () => {
  const saved = localStorage.getItem(KEY)
  const choice = ref<FontScaleKey>(isFontScaleKey(saved) ? saved : DEFAULT_KEY)

  function apply() {
    document.documentElement.style.setProperty('--ui-scale', String(scaleOf(choice.value)))
  }
  watch(choice, (value) => { localStorage.setItem(KEY, value); apply() }, { immediate: true })

  return { choice }
})
