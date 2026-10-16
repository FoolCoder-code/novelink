import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter, RouterView, type Router } from 'vue-router'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useDirtyStore, type DirtySource } from '@/stores/dirty'
import { useUnsavedGuard } from './useUnsavedGuard'

vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: vi.fn() }))

type CloseHandler = (event: { preventDefault: () => void }) => Promise<void>

let closeHandler: CloseHandler | null
let guard: ReturnType<typeof useUnsavedGuard>
const unlisten = vi.fn<() => void>()
let mounted: { unmount: () => void }[] = []

function source() {
  return { save: vi.fn<() => Promise<void>>(() => Promise.resolve()), discard: vi.fn<() => void>() }
}

function useTauriWindow() {
  vi.mocked(getCurrentWindow).mockReturnValue({
    onCloseRequested: vi.fn(async (handler: CloseHandler) => {
      closeHandler = handler
      return unlisten
    }),
  } as unknown as ReturnType<typeof getCurrentWindow>)
}

function makeRouter(page: DirtySource): Router {
  const Page = defineComponent({
    setup() {
      guard = useUnsavedGuard('entry', page)
      return () => h('div')
    },
  })
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/entry', component: Page },
      { path: '/other', component: { render: () => h('div') } },
    ],
  })
}

async function mountPage(page: DirtySource = source()) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = makeRouter(page)
  await router.push('/entry')
  const wrapper = mount(defineComponent({ render: () => h(RouterView) }), {
    global: { plugins: [pinia, router] },
  })
  await flushPromises()
  mounted.push(wrapper)
  return { wrapper, router, dirty: useDirtyStore() }
}

async function leaveAndAnswer(
  router: Router,
  dirty: ReturnType<typeof useDirtyStore>,
  choice: 'save' | 'discard' | 'cancel',
) {
  const navigation = router.push('/other')
  await vi.waitFor(() => expect(dirty.confirmOpen).toBe(true))
  dirty.answer(choice)
  await navigation
}

beforeEach(() => {
  closeHandler = null
  mounted = []
  unlisten.mockClear()
  useTauriWindow()
})

afterEach(() => {
  mounted.forEach((wrapper) => wrapper.unmount())
})

describe('useUnsavedGuard', () => {
  it('registers the source on mount and unregisters on unmount', async () => {
    const { wrapper, dirty } = await mountPage()
    expect(dirty.sources.has('entry')).toBe(true)
    wrapper.unmount()
    expect(dirty.sources.has('entry')).toBe(false)
  })

  it('marks the source dirty and clean', async () => {
    const { dirty } = await mountPage()
    guard.markDirty()
    expect(dirty.isDirty).toBe(true)
    guard.markClean()
    expect(dirty.isDirty).toBe(false)
  })

  it('blocks route leave when the user cancels', async () => {
    const { router, dirty } = await mountPage()
    guard.markDirty()
    await leaveAndAnswer(router, dirty, 'cancel')
    expect(router.currentRoute.value.path).toBe('/entry')
  })

  it('allows route leave when the user discards', async () => {
    const page = source()
    const { router, dirty } = await mountPage(page)
    guard.markDirty()
    await leaveAndAnswer(router, dirty, 'discard')
    expect(router.currentRoute.value.path).toBe('/other')
    expect(page.discard).toHaveBeenCalledTimes(1)
  })

  it('allows route leave when the user saves', async () => {
    const page = source()
    const { router, dirty } = await mountPage(page)
    guard.markDirty()
    await leaveAndAnswer(router, dirty, 'save')
    expect(router.currentRoute.value.path).toBe('/other')
    expect(page.save).toHaveBeenCalledTimes(1)
  })

  it('allows route leave without a dialog when clean', async () => {
    const { router, dirty } = await mountPage()
    await router.push('/other')
    expect(router.currentRoute.value.path).toBe('/other')
    expect(dirty.confirmOpen).toBe(false)
  })

  it('prompts on beforeunload only while dirty', async () => {
    await mountPage()
    guard.markDirty()
    await flushPromises()
    const dirtyEvent = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(dirtyEvent)
    expect(dirtyEvent.defaultPrevented).toBe(true)
    guard.markClean()
    await flushPromises()
    const cleanEvent = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(cleanEvent)
    expect(cleanEvent.defaultPrevented).toBe(false)
  })

  it('prevents window close when the user cancels', async () => {
    const { dirty } = await mountPage()
    guard.markDirty()
    const event = { preventDefault: vi.fn() }
    const closing = closeHandler!(event)
    await vi.waitFor(() => expect(dirty.confirmOpen).toBe(true))
    dirty.answer('cancel')
    await closing
    expect(event.preventDefault).toHaveBeenCalledTimes(1)
  })

  it('allows window close when the user discards', async () => {
    const { dirty } = await mountPage()
    guard.markDirty()
    const event = { preventDefault: vi.fn() }
    const closing = closeHandler!(event)
    await vi.waitFor(() => expect(dirty.confirmOpen).toBe(true))
    dirty.answer('discard')
    await closing
    expect(event.preventDefault).not.toHaveBeenCalled()
  })

  it('removes listeners on unmount', async () => {
    const { wrapper } = await mountPage()
    guard.markDirty()
    await flushPromises()
    wrapper.unmount()
    expect(unlisten).toHaveBeenCalledTimes(1)
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
  })

  it('does not throw outside Tauri', async () => {
    vi.mocked(getCurrentWindow).mockImplementation(() => {
      throw new TypeError('no __TAURI_INTERNALS__')
    })
    const page = source()
    const { router, dirty } = await mountPage(page)
    expect(dirty.sources.has('entry')).toBe(true)
    guard.markDirty()
    await leaveAndAnswer(router, dirty, 'discard')
    expect(router.currentRoute.value.path).toBe('/other')
  })
})
