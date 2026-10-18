import { defineStore } from 'pinia'
import { ref, watch } from 'vue'

export const EDITOR_FONT_SIZES = [
  { key: 'small', size: 15 },
  { key: 'medium', size: 17 },
  { key: 'large', size: 19 },
  { key: 'extraLarge', size: 21 },
] as const

export type EditorFontSizeKey = (typeof EDITOR_FONT_SIZES)[number]['key']

const KEY = 'novelink.editorFontSize'
const DEFAULT_KEY: EditorFontSizeKey = 'medium'
const PROSE_BASE = { size: 17, lineHeight: 30 }
const FOCUS_BASE = { size: 19, lineHeight: 34 }
const FOCUS_EXTRA = 2

/** Line heights keep each size's ratio to the default step, so the page changes only in proportion. */
export function editorMetrics(size: number) {
  const focusSize = size + FOCUS_EXTRA
  return {
    size,
    lineHeight: Math.round((size * PROSE_BASE.lineHeight) / PROSE_BASE.size),
    focusSize,
    focusLineHeight: Math.round((focusSize * FOCUS_BASE.lineHeight) / FOCUS_BASE.size),
  }
}

function isEditorFontSizeKey(value: unknown): value is EditorFontSizeKey {
  return EDITOR_FONT_SIZES.some((step) => step.key === value)
}

/** Writing and focus prose size, published as CSS variables on <html>. Persisted like the interface scale. */
export const useEditorFontSizeStore = defineStore('editorFontSize', () => {
  const saved = localStorage.getItem(KEY)
  const choice = ref<EditorFontSizeKey>(isEditorFontSizeKey(saved) ? saved : DEFAULT_KEY)

  function apply() {
    const size = EDITOR_FONT_SIZES.find((step) => step.key === choice.value)!.size
    const metrics = editorMetrics(size)
    const style = document.documentElement.style
    style.setProperty('--editor-font-size', `${metrics.size}px`)
    style.setProperty('--editor-line-height', `${metrics.lineHeight}px`)
    style.setProperty('--editor-focus-font-size', `${metrics.focusSize}px`)
    style.setProperty('--editor-focus-line-height', `${metrics.focusLineHeight}px`)
  }
  watch(choice, (value) => { localStorage.setItem(KEY, value); apply() }, { immediate: true })

  return { choice }
})
