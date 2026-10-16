import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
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
  unlisten.mockClear()
  useTauriWindow()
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

  it('adds a beforeunload listener only while dirty', async () => {
    await mountPage()
    const add = vi.spyOn(window, 'addEventListener')
    const remove = vi.spyOn(window, 'removeEventListener')
    guard.markDirty()
    await flushPromises()
    expect(add).toHaveBeenCalledWith('beforeunload', expect.any(Function))
    guard.markClean()
    await flushPromises()
    expect(remove).toHaveBeenCalledWith('beforeunload', expect.any(Function))
    add.mockRestore()
    remove.mockRestore()
  })

  it('sets returnValue on beforeunload while dirty', async () => {
    await mountPage()
    const add = vi.spyOn(window, 'addEventListener')
    guard.markDirty()
    await flushPromises()
    const handler = add.mock.calls.find(([type]) => type === 'beforeunload')![1] as (e: BeforeUnloadEvent) => void
    const event = { returnValue: true } as BeforeUnloadEvent
    handler(event)
    expect(event.returnValue).toBe('')
    add.mockRestore()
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
    const remove = vi.spyOn(window, 'removeEventListener')
    wrapper.unmount()
    expect(unlisten).toHaveBeenCalledTimes(1)
    expect(remove).toHaveBeenCalledWith('beforeunload', expect.any(Function))
    remove.mockRestore()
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
