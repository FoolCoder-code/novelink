import { defineStore } from 'pinia'
import { ref } from 'vue'

/** Open state of the Ctrl K palette. Remembers the focused element so close can return to it. */
export const usePaletteStore = defineStore('palette', () => {
  const isOpen = ref(false)
  let returnTo: HTMLElement | null = null

  function open() {
    if (isOpen.value) return
    returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null
    isOpen.value = true
  }

  function close() {
    if (!isOpen.value) return
    isOpen.value = false
    const target = returnTo
    returnTo = null
    if (target?.isConnected) target.focus()
  }

  function toggle() {
    if (isOpen.value) close()
    else open()
  }

  return { isOpen, open, close, toggle }
})
