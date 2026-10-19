import { defineStore } from 'pinia'
import { ref } from 'vue'

/** The right panel content of the active page. Pages report it through useInspectorPanel. */
export const useInspectorStore = defineStore('inspector', () => {
  const hasContent = ref(false)
  let onClose: () => void = () => {}

  function report(has: boolean, close: () => void) {
    hasContent.value = has
    onClose = close
  }

  function close() {
    onClose()
  }

  return { hasContent, report, close }
})
