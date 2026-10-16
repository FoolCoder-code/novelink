import { onBeforeUnmount, onMounted } from 'vue'

type Combo = `mod+${string}`

const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)

export function useShortcut(combo: Combo, handler: (event: KeyboardEvent) => void) {
  const key = combo.slice(4).toLowerCase()

  function onKeydown(event: KeyboardEvent) {
    const modPressed = isMac ? event.metaKey : event.ctrlKey
    if (!modPressed || event.altKey || event.shiftKey) return
    if (event.key.toLowerCase() !== key) return
    event.preventDefault()
    handler(event)
  }

  onMounted(() => window.addEventListener('keydown', onKeydown))
  onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
}
