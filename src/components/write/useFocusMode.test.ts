import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, reactive, ref, type Ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { useSettingsStore } from '@/stores/settings'
import { useToastStore } from '@/stores/toast'
import { useFocusMode, type Settleable } from './useFocusMode'

const route = reactive<{ path: string; query: Record<string, string> }>({ path: '/write/s1', query: {} })
const router = { replace: vi.fn() }

vi.mock('vue-router', () => ({
  useRoute: () => route,
  useRouter: () => router,
}))

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => (resolve = done))
  return { promise, resolve }
}

function settleable(): Settleable & { calls: number } {
  const source = { calls: 0, settle: async () => {} }
  source.settle = async () => {
    source.calls += 1
  }
  return source
}

function holdingSettle(): Settleable & { release: () => void } {
  const gate = deferred()
  return { settle: () => gate.promise, release: gate.resolve }
}

const mounted: VueWrapper[] = []

function setup(options: { page?: Settleable; overlay?: Settleable; missing?: boolean } = {}) {
  const page: Ref<Settleable | null> = ref(options.page ?? settleable())
  const overlay: Ref<Settleable | null> = ref(options.overlay ?? settleable())
  const missing = ref(options.missing ?? false)
  let api!: ReturnType<typeof useFocusMode>
  mounted.push(mount(
    defineComponent({
      setup() {
        api = useFocusMode({ page, overlay, missing: computed(() => missing.value) })
        return () => null
      },
    }),
  ))
  return { api, page, overlay, missing }
}

beforeEach(() => {
  setActivePinia(createPinia())
  route.path = '/write/s1'
  route.query = {}
  router.replace.mockReset()
})

afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount())
  vi.clearAllMocks()
})

describe('useFocusMode', () => {
  it('opens the overlay after the page editor settles', async () => {
    const page = holdingSettle()
    const { api } = setup({ page })
    route.query = { mode: 'focus' }
    await flushPromises()
    expect(api.focusing.value).toBe(true)
    expect(api.overlayOpen.value).toBe(false)
    page.release()
    await flushPromises()
    expect(api.overlayOpen.value).toBe(true)
  })

  it('settles the overlay before the page editor reloads on exit', async () => {
    const overlay = holdingSettle()
    const { api } = setup({ overlay })
    route.query = { mode: 'focus' }
    await flushPromises()
    expect(api.overlayOpen.value).toBe(true)

    route.query = {}
    await flushPromises()
    expect(api.overlayOpen.value).toBe(true)
    expect(api.pageKey.value).toBe(0)

    overlay.release()
    await flushPromises()
    expect(api.overlayOpen.value).toBe(false)
    expect(api.pageKey.value).toBe(1)
  })

  it('opens at mount when the route already has the focus mode', async () => {
    route.query = { mode: 'focus' }
    const { api } = setup()
    await flushPromises()
    expect(api.overlayOpen.value).toBe(true)
  })

  it('never opens when focus is left before the page editor settles', async () => {
    const page = holdingSettle()
    const { api } = setup({ page })
    route.query = { mode: 'focus' }
    await flushPromises()
    route.query = {}
    await flushPromises()
    page.release()
    await flushPromises()
    expect(api.overlayOpen.value).toBe(false)
    expect(api.pageKey.value).toBe(0)
  })

  it('removes the mode query when the route has no scene', async () => {
    route.query = { mode: 'focus', keep: '1' }
    setup({ missing: true })
    await flushPromises()
    expect(router.replace).toHaveBeenCalledWith({ path: '/write/s1', query: { keep: '1' } })
  })

  it('keeps the mode query when the scene exists', async () => {
    route.query = { mode: 'focus' }
    setup({ missing: false })
    await flushPromises()
    expect(router.replace).not.toHaveBeenCalled()
  })
})

describe('useFocusMode toast queue', () => {
  beforeEach(() => {
    useSettingsStore().focusStatusBar = 'never'
  })

  it('holds toasts raised in focus mode and shows the latest once on exit', async () => {
    route.query = { mode: 'focus' }
    setup()
    await flushPromises()
    const toast = useToastStore()
    toast.push('first')
    toast.push('second', 'info')
    await flushPromises()
    expect(toast.current).toBeNull()

    const push = vi.spyOn(toast, 'push')
    route.query = {}
    await flushPromises()
    expect(push).toHaveBeenCalledTimes(1)
    expect(toast.current?.text).toBe('second')
    expect(toast.current?.kind).toBe('info')
  })

  it('leaves toasts raised outside focus mode in the store', async () => {
    setup()
    const toast = useToastStore()
    toast.push('before focus')
    await flushPromises()
    expect(toast.current?.text).toBe('before focus')
  })

  it('shows nothing on exit when focus mode raised no toast', async () => {
    route.query = { mode: 'focus' }
    setup()
    await flushPromises()
    const toast = useToastStore()
    route.query = {}
    await flushPromises()
    expect(toast.current).toBeNull()
  })

  it('keeps the queue when focus returns before the exit settles', async () => {
    const overlay = holdingSettle()
    route.query = { mode: 'focus' }
    setup({ overlay })
    await flushPromises()
    const toast = useToastStore()
    toast.push('kept')
    await flushPromises()

    route.query = {}
    await flushPromises()
    route.query = { mode: 'focus' }
    await flushPromises()
    overlay.release()
    await flushPromises()
    expect(toast.current).toBeNull()

    route.query = {}
    await flushPromises()
    expect(toast.current?.text).toBe('kept')
  })
})

describe('useFocusMode with a status bar that shows', () => {
  it('leaves toasts raised in focus mode in the status bar, always or while a message shows', async () => {
    for (const choice of ['message', 'always'] as const) {
      useSettingsStore().focusStatusBar = choice
      route.query = { mode: 'focus' }
      setup()
      await flushPromises()
      const toast = useToastStore()
      toast.push(`shown ${choice}`)
      await flushPromises()
      expect(toast.current?.text).toBe(`shown ${choice}`)
      const push = vi.spyOn(toast, 'push')
      route.query = {}
      await flushPromises()
      expect(push).not.toHaveBeenCalled()
      push.mockRestore()
      toast.clear()
      mounted.splice(0).forEach((wrapper) => wrapper.unmount())
    }
  })
})
