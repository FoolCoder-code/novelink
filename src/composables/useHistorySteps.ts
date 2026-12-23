import { ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useSessionStore } from '@/stores/session'

/** What vue-router keeps with each entry of the history. */
interface Entry {
  back?: string | null
  forward?: string | null
  position?: number
}

const entry = () => (window.history.state ?? {}) as Entry

/** The way back and forward through the visited pages. It ends where another project was opened: older pages show data that is closed. */
export function useHistorySteps() {
  const router = useRouter()
  const session = useSessionStore()
  const canBack = ref(false)
  const canForward = ref(false)
  let first = 0
  let opened = false

  function look() {
    const { back, forward, position = 0 } = entry()
    if (opened) first = position
    opened = false
    canBack.value = back != null && position > first
    canForward.value = forward != null
  }

  router.afterEach(() => look())
  // The page that a new session starts on comes right after the session itself.
  watch(() => session.info?.id, (now, before) => {
    if (before !== undefined || now === undefined) opened = true
  }, { flush: 'sync' })

  return { canBack, canForward, back: () => router.back(), forward: () => router.forward() }
}
