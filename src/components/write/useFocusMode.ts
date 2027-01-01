import { computed, nextTick, onMounted, ref, watch, type ComputedRef, type Ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useSettingsStore } from '@/stores/settings'
import { useToastStore, type ToastMessage } from '@/stores/toast'

export interface Settleable {
  settle: () => Promise<void>
}

/**
 * Drives focus mode from `?mode=focus`. The page editor and the overlay editor never write at once:
 * entering settles the page editor before the overlay mounts; leaving settles the overlay before the
 * page editor reloads the scene.
 */
export function useFocusMode(options: {
  page: Ref<Settleable | null>
  overlay: Ref<Settleable | null>
  /** True once the scene list has loaded without the route's scene. */
  missing: ComputedRef<boolean>
}) {
  const route = useRoute()
  const router = useRouter()
  const focusing = computed(() => route.query.mode === 'focus')
  const overlayOpen = ref(false)
  /** Bumped after the overlay closes, so the page editor reloads the text the overlay saved. */
  const pageKey = ref(0)
  let run = 0
  const toast = useToastStore()
  const settings = useSettingsStore()
  /** The latest toast raised in focus mode while the status bar never shows there; it shows once on exit. */
  const queued = ref<ToastMessage | null>(null)

  async function enter() {
    const current = ++run
    await options.page.value?.settle()
    if (current === run && focusing.value) overlayOpen.value = true
  }

  async function leave() {
    const current = ++run
    if (!overlayOpen.value) return
    await options.overlay.value?.settle()
    if (current !== run) return
    overlayOpen.value = false
    await nextTick()
    pageKey.value++
  }

  function release() {
    if (focusing.value || !queued.value) return
    const { text, kind } = queued.value
    queued.value = null
    toast.push(text, kind)
  }

  watch(focusing, (on) => {
    if (on) void enter()
    else void leave().then(release)
  })

  watch(
    () => toast.current,
    (message) => {
      if (!message || !focusing.value || settings.focusStatusBar !== 'never') return
      queued.value = message
      toast.clear()
    },
  )

  watch(
    () => focusing.value && options.missing.value,
    (strip) => {
      if (!strip) return
      const query = { ...route.query }
      delete query.mode
      void router.replace({ path: route.path, query })
    },
    { immediate: true },
  )

  onMounted(() => {
    if (focusing.value) void enter()
  })

  return { focusing, overlayOpen, pageKey }
}
