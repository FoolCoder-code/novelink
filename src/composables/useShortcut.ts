import { onBeforeUnmount, onMounted } from 'vue'
import { type KeybindAction, matchesKeybind, useKeybindsStore } from '@/stores/keybinds'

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

/** Calls handler with the action whose registry binding matches the keydown. Skips events a handler already took. */
export function useKeybindShortcut(actions: readonly KeybindAction[], handler: (action: KeybindAction, event: KeyboardEvent) => void) {
  const keybinds = useKeybindsStore()

  function onKeydown(event: KeyboardEvent) {
    if (event.defaultPrevented) return
    const action = actions.find((name) =>
      [keybinds.bindings[name].primary, ...keybinds.bindings[name].secondary].some((descriptor) => matchesKeybind(event, descriptor)),
    )
    if (action) handler(action, event)
  }

  onMounted(() => window.addEventListener('keydown', onKeydown))
  onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
}
