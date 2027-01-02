import { defineStore } from 'pinia'
import { ref } from 'vue'

/** The right panel content of the active page. Pages report it through useInspectorPanel. */
export const useInspectorStore = defineStore('inspector', () => {
  const hasContent = ref(false)
  /** Where only one of the page and its panel fits, the one shown. */
  const pane = ref<'main' | 'inspector'>('main')
  let onClose: () => void = () => {}

  function report(has: boolean, close: () => void) {
    hasContent.value = has
    onClose = close
  }

  function close() {
    onClose()
  }

  return { hasContent, pane, report, close }
})
