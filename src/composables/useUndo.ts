import { useRoute, useRouter } from 'vue-router'
import { useUndoStore } from '@/stores/undo'

/** Runs undo or redo, then shows the page the action was made on. */
export function useUndo(): (redo: boolean) => Promise<void> {
  const undo = useUndoStore()
  const route = useRoute()
  const router = useRouter()
  return (redo) => undo.run(redo, () => route.fullPath, (page) => router.push(page))
}
