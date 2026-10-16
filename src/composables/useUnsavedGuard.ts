import { computed, onMounted, onUnmounted, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useDirtyStore, type DirtySource } from '@/stores/dirty'

export function useUnsavedGuard(id: string, source: DirtySource) {
  const dirty = useDirtyStore()
  const dirtyHere = computed(() => dirty.dirtyIds.includes(id))
  let unlistenClose: (() => void) | null = null
  let unmounted = false

  function onBeforeUnload(event: BeforeUnloadEvent) {
    event.preventDefault()
    event.returnValue = 'unsaved'
  }

  watch(dirtyHere, (isDirty) => {
    if (isDirty) window.addEventListener('beforeunload', onBeforeUnload)
    else window.removeEventListener('beforeunload', onBeforeUnload)
  })

  onBeforeRouteLeave(() => dirty.confirmDiscard())

  onMounted(async () => {
    dirty.register(id, source)
    try {
      const unlisten = await getCurrentWindow().onCloseRequested(async (event) => {
        if (!(await dirty.confirmDiscard())) event.preventDefault()
      })
      if (unmounted) unlisten()
      else unlistenClose = unlisten
    } catch {
      /* not running inside Tauri */
    }
  })

  onUnmounted(() => {
    unmounted = true
    dirty.unregister(id)
    window.removeEventListener('beforeunload', onBeforeUnload)
    unlistenClose?.()
    unlistenClose = null
  })

  return {
    markDirty: () => dirty.setDirty(id, true),
    markClean: () => dirty.setDirty(id, false),
  }
}
