import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import { getCurrentWebview } from '@tauri-apps/api/webview'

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

function getCurrentWebviewOrNull() {
  try {
    return getCurrentWebview()
  } catch {
    return null
  }
}

/**
 * Whole-UI scale, persisted like the theme. The window zooms its page, as a browser does with Ctrl and +.
 * A zoom in CSS would leave pointer positions and element boxes in two different units, and every menu and tip off its control.
 */
export const useFontSizeStore = defineStore('fontSize', () => {
  const saved = localStorage.getItem(KEY)
  const choice = ref<FontScaleKey>(isFontScaleKey(saved) ? saved : DEFAULT_KEY)

  function apply() {
    // A plain browser has no window to ask, and a zoom of its own.
    getCurrentWebviewOrNull()?.setZoom(scaleOf(choice.value)).catch((error) => console.warn('Could not scale the interface', error))
  }
  watch(choice, (value) => { localStorage.setItem(KEY, value); apply() }, { immediate: true })

  return { choice }
})
