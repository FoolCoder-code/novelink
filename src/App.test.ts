import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory } from 'vue-router'
import { getSetting } from '@/api/registry'
import { sessionInfo, type SessionInfo } from '@/api/session'
import { pickerAction, setPickerKeyMap } from '@/mention/pickerKeys'
import { useKeybindsStore } from '@/stores/keybinds'
import { getTypeHealth } from '@/api/world'
import { useDbStore } from '@/stores/db'
import { useConfirmStore } from '@/stores/confirm'
import { usePaletteStore } from '@/stores/palette'
import { useUndoStore } from '@/stores/undo'
import { useDirtyStore } from '@/stores/dirty'
import { useInspectorStore } from '@/stores/inspector'
import { usePageStatusStore } from '@/stores/pageStatus'
import { useSessionStore } from '@/stores/session'
import { useSettingsStore } from '@/stores/settings'
import { useToastStore } from '@/stores/toast'

vi.mock('@/api/session')
vi.mock('@/api/registry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/registry')>()),
  getSetting: vi.fn(() => Promise.resolve(null)),
  listRegistryProjects: vi.fn(() => Promise.resolve([])),
  setSetting: vi.fn(() => Promise.resolve()),
}))

vi.mock('@/api/world', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/world')>()),
  getTypeHealth: vi.fn(() => Promise.resolve({ missingTypeEntries: [], total: 0 })),
}))

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    minimize: () => Promise.resolve(),
    toggleMaximize: () => Promise.resolve(),
    close: () => Promise.resolve(),
    isMaximized: () => Promise.resolve(false),
    onResized: () => Promise.resolve(() => {}),
  }),
}))

import App from './App.vue'
import { createAppRouter } from './router'

const projectSession: SessionInfo = {
  kind: 'project',
  path: '/p/novel',
  id: 'p1',
  name: '長篇 Novel',
  groupStatus: 'none',
  groupId: null,
  groupFolder: null,
}

const attachedSession: SessionInfo = { ...projectSession, groupStatus: 'attached', groupId: 'g1', groupFolder: '/g/world' }

const groupSession: SessionInfo = {
  kind: 'group',
  path: '/g/world',
  id: 'g1',
  name: '世界觀 World',
  groupStatus: null,
  groupId: null,
  groupFolder: null,
}

const mounted: VueWrapper[] = []

afterEach(async () => {
  await flushPromises()
  mounted.splice(0).forEach((wrapper) => wrapper.unmount())
  await flushPromises()
})

async function mountAt(path: string, info: SessionInfo | null) {
  const pinia = createPinia()
  setActivePinia(pinia)
  if (info) vi.mocked(sessionInfo).mockResolvedValue(info)
  else vi.mocked(sessionInfo).mockRejectedValue({ code: 'noSession', message: 'none' })
  const router = createAppRouter(createMemoryHistory())
  await router.push(path)
  await router.isReady()
  const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia, router] } })
  mounted.push(wrapper)
  await flushPromises()
  return { wrapper, router }
}

describe('App', () => {
  it('marks the matching DB nav item as the current page', async () => {
    const { wrapper } = await mountAt('/db', projectSession)
    const db = wrapper.find('button[aria-label="設定庫 DB"]')
    expect(db.attributes('aria-current')).toBe('page')
  })

  it('shows the project name and a PROJECT tag in a project session', async () => {
    const { wrapper } = await mountAt('/db', projectSession)
    expect(wrapper.find('.nl-titlebar__project').text()).toBe('長篇 Novel')
    expect(wrapper.find('.nl-titlebar__scope').text()).toBe('PROJECT')
  })

  it('shows the GROUP label in a group session', async () => {
    const { wrapper } = await mountAt('/group/db', groupSession)
    expect(wrapper.find('.nl-titlebar__scope').text()).toBe('GROUP')
  })

  it('shows only the reduced navigation with no session', async () => {
    const { wrapper } = await mountAt('/projects', null)
    const labels = wrapper.findAll('.nl-rail button').map((b) => b.attributes('aria-label'))
    expect(labels).toEqual(['專案 Projects', '全域設定 Global settings'])
  })

  it('navigates when a nav button is clicked', async () => {
    const { wrapper, router } = await mountAt('/db', projectSession)
    await wrapper.find('button[aria-label="寫作 Writing"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/write'))
  })

  it('shows Unsaved while a page holds unsaved changes', async () => {
    const { wrapper } = await mountAt('/db', projectSession)
    expect(wrapper.find('.nl-status__ok').exists()).toBe(true)
    const dirty = useDirtyStore()
    dirty.register('entry', { save: () => Promise.resolve(), discard: () => {} })
    dirty.setDirty('entry', true)
    await flushPromises()
    expect(wrapper.find('.nl-status__warn').exists()).toBe(true)
    expect(wrapper.text()).toContain('未儲存 Unsaved')
  })

  it('mounts the unsaved-changes dialog at the app root', async () => {
    const { wrapper } = await mountAt('/db', projectSession)
    const dirty = useDirtyStore()
    dirty.register('entry', { save: () => Promise.resolve(), discard: () => {} })
    dirty.setDirty('entry', true)
    const result = dirty.confirmDiscard()
    await flushPromises()
    expect(wrapper.find('[role="alertdialog"]').exists()).toBe(true)
    dirty.answer('cancel')
    await expect(result).resolves.toBe(false)
  })

  it('shows the toast message at the end of the status bar', async () => {
    const { wrapper } = await mountAt('/db', projectSession)
    useToastStore().push('寫入失敗', 'error')
    await flushPromises()
    const footer = wrapper.get('footer')
    expect(footer.get('.nl-status-message button').text()).toContain('寫入失敗')
  })

  it('shows the page status items in the status bar and removes them when cleared', async () => {
    const { wrapper } = await mountAt('/db', projectSession)
    usePageStatusStore().setItems(['第 3 章', '4 字'])
    await flushPromises()
    const items = wrapper.findAll('.nl-status__item').map((item) => item.text())
    expect(items[0]).toContain('第 3 章')
    expect(items[1]).toContain('4 字')
    usePageStatusStore().clear()
    await flushPromises()
    expect(wrapper.findAll('.nl-status__item')).toHaveLength(0)
  })

  it('navigates from the reduced navigation with no session', async () => {
    const { wrapper, router } = await mountAt('/projects', null)
    await wrapper.find('button[aria-label="全域設定 Global settings"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/settings/global'))
  })
})

describe('App keybinds', () => {
  afterEach(() => setPickerKeyMap())

  it('loads the saved keybinds at startup', async () => {
    await mountAt('/db', projectSession)
    expect(vi.mocked(getSetting)).toHaveBeenCalledWith('keybinds')
  })

  it('applies a rebinding to the mention picker at once', async () => {
    await mountAt('/db', projectSession)
    const ctrlJ = { key: 'k', ctrl: true, alt: false, shift: false, meta: false }
    expect(await useKeybindsStore().setPrimary('linkPickerDown', ctrlJ)).toBe(true)
    await flushPromises()
    expect(pickerAction(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))).toBe('down')
    expect(pickerAction(new KeyboardEvent('keydown', { key: 'ArrowDown' }))).toBeNull()
  })
})

function pressCtrl(key: string, target: EventTarget = window) {
  const event = new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true })
  target.dispatchEvent(event)
  return flushPromises()
}

describe('App page switch keybinds', () => {
  it('switches to the nav rail page at the pressed position with a session', async () => {
    const { router } = await mountAt('/overview', projectSession)
    await pressCtrl('3')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/db'))
    await pressCtrl('5')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/graph'))
  })

  it('works while focus is in a text field', async () => {
    const { router } = await mountAt('/overview', projectSession)
    const input = document.createElement('input')
    document.body.append(input)
    await pressCtrl('2', input)
    input.remove()
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/write'))
  })

  it('does nothing with no session, where the nav rail has no pages', async () => {
    const { router } = await mountAt('/projects', null)
    await pressCtrl('1')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/projects'))
  })

  it('uses the group pages, so Ctrl+5 does nothing in a group window', async () => {
    const { router } = await mountAt('/group/db', groupSession)
    await pressCtrl('1')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/group/overview'))
    await pressCtrl('5')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/group/overview'))
  })

  it('does not switch behind the open command palette', async () => {
    const { router } = await mountAt('/overview', projectSession)
    usePaletteStore().open()
    await pressCtrl('3')
    expect(router.currentRoute.value.path).toBe('/overview')
    usePaletteStore().close()
  })

  it('does not switch while a confirmation is open', async () => {
    const { router } = await mountAt('/overview', projectSession)
    const asked = useConfirmStore().ask({ title: 'T', text: 'X', confirmLabel: 'OK', danger: false })
    await pressCtrl('3')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/overview'))
    useConfirmStore().answer(false)
    await asked
    await pressCtrl('3')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/db'))
  })
})

describe('App undo keys', () => {
  const press = (init: KeyboardEventInit, target: EventTarget = window) => {
    const event = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true, ...init })
    target.dispatchEvent(event)
    return event
  }

  it('undoes with Ctrl+Z and redoes with Ctrl+Shift+Z', async () => {
    await mountAt('/overview', projectSession)
    const run = vi.spyOn(useUndoStore(), 'run').mockResolvedValue()
    expect(press({}).defaultPrevented).toBe(true)
    press({ key: 'Z', shiftKey: true })
    press({ repeat: true })
    expect(run.mock.calls.map(([redo]) => redo)).toEqual([false, true])
  })

  it('leaves a text field its own undo, and waits while the palette or a confirmation is open', async () => {
    await mountAt('/overview', projectSession)
    const run = vi.spyOn(useUndoStore(), 'run').mockResolvedValue()
    const area = document.createElement('textarea')
    const box = Object.assign(document.createElement('input'), { type: 'checkbox' })
    document.body.append(area, box)
    expect(press({}, area).defaultPrevented).toBe(false)
    expect(run).not.toHaveBeenCalled()
    press({}, box)
    expect(run).toHaveBeenCalledTimes(1)
    usePaletteStore().open()
    press({})
    usePaletteStore().close()
    const asked = useConfirmStore().ask({ title: 'T', text: 'X', confirmLabel: 'OK', danger: false })
    press({})
    expect(run).toHaveBeenCalledTimes(1)
    useConfirmStore().answer(false)
    await asked
    area.remove()
    box.remove()
  })
})

describe('App right panel', () => {
  const panel = (wrapper: VueWrapper) => wrapper.get<HTMLElement>('#shell-inspector').element

  afterEach(() => {
    vi.mocked(getSetting).mockImplementation(() => Promise.resolve(null))
  })

  it('hides the panel on a page without content when the setting is off', async () => {
    const { wrapper } = await mountAt('/overview', projectSession)
    expect(panel(wrapper).style.display).toBe('none')
  })

  it('shows the panel permanently when the setting is on', async () => {
    vi.mocked(getSetting).mockImplementation((key) => Promise.resolve(key === 'inspectorPersistent' ? 'true' : null))
    const { wrapper } = await mountAt('/overview', projectSession)
    expect(panel(wrapper).style.display).toBe('')
  })

  it('shows the panel while the page has content and closes it through the page', async () => {
    const { wrapper } = await mountAt('/overview', projectSession)
    const close = vi.fn()
    useInspectorStore().report(true, close)
    await flushPromises()
    expect(panel(wrapper).style.display).toBe('')

    await wrapper.get('.nl-shell__inspector-close').trigger('click')
    expect(close).toHaveBeenCalledOnce()
  })

  it('applies a change of the setting at once', async () => {
    const { wrapper } = await mountAt('/overview', projectSession)
    const settings = useSettingsStore()
    await settings.setInspectorPersistent(true)
    await flushPromises()
    expect(panel(wrapper).style.display).toBe('')

    await settings.setInspectorPersistent(false)
    await flushPromises()
    expect(panel(wrapper).style.display).toBe('none')
  })
})

describe('App sidebar and DB store', () => {
  it('hides the sidebar on routes without sidebar meta', async () => {
    const { wrapper } = await mountAt('/overview', projectSession)
    expect(wrapper.find('#shell-sidebar').exists()).toBe(false)
  })

  it('shows the sidebar on routes with sidebar meta', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    vi.mocked(sessionInfo).mockResolvedValue(projectSession)
    const router = createAppRouter(createMemoryHistory())
    router.addRoute({ path: '/with-sidebar', component: { render: () => null }, meta: { sidebar: true } })
    await router.push('/with-sidebar')
    await router.isReady()
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia, router] } })
    mounted.push(wrapper)
    await flushPromises()
    expect(wrapper.find('#shell-sidebar').exists()).toBe(true)
  })

  it.each([
    ['/db', attachedSession],
    ['/group/db', groupSession],
    ['/timeline', attachedSession],
    ['/graph', attachedSession],
    ['/group/timeline', groupSession],
    ['/group/graph', groupSession],
  ])('puts the version switch above the project button in the sidebar foot on %s', async (path, info) => {
    const { wrapper } = await mountAt(path, info)
    const foot = wrapper.get('.nl-shell__sidebar-foot').element
    const vs = foot.querySelector('.vs')!
    const projects = foot.querySelector('a[href="/projects"]')!
    expect(vs.compareDocumentPosition(projects) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('keeps the DB sidebar content inside the shell-sidebar aside, above the foot', async () => {
    const { wrapper } = await mountAt('/db', attachedSession)
    const aside = wrapper.get('aside#shell-sidebar').element
    expect(aside.querySelector('.dbs')).not.toBeNull()
    expect(aside.querySelector('.vs')).toBeNull()
    expect(aside.nextElementSibling?.classList.contains('nl-shell__sidebar-foot')).toBe(true)
  })

  it('shows no version switch foot on the write page', async () => {
    const { wrapper } = await mountAt('/write', attachedSession)
    expect(wrapper.find('.nl-shell__sidebar-foot').exists()).toBe(false)
  })

  it('resets the DB store when the open session changes', async () => {
    await mountAt('/write', projectSession)
    const db = useDbStore()
    db.currentTypeId = 't-char'
    useSessionStore().info = { ...projectSession, id: 'p2' }
    await flushPromises()
    expect(db.currentTypeId).toBeNull()
  })
})

describe('App shell sidebar width', () => {
  it.each([
    ['/db', attachedSession],
    ['/timeline', attachedSession],
    ['/graph', attachedSession],
    ['/write', attachedSession],
  ])('uses the same width range and default on %s', async (path, info) => {
    const { wrapper } = await mountAt(path, info)
    const handle = wrapper.get('.nl-pane__handle')
    expect(handle.attributes('aria-valuemin')).toBe('220')
    expect(handle.attributes('aria-valuemax')).toBe('264')
    expect(handle.attributes('aria-valuenow')).toBe('240')
  })

  it('keeps a width dragged on the DB page when the timeline opens', async () => {
    const { wrapper, router } = await mountAt('/db', attachedSession)
    await wrapper.get('.nl-pane__handle').trigger('keydown', { key: 'ArrowRight' })
    await router.push('/timeline')
    await flushPromises()
    expect(wrapper.get('.nl-pane__handle').attributes('aria-valuenow')).toBe('248')
  })
})

describe('App command palette', () => {
  function pressCtrlK(target: EventTarget = window) {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }))
  }

  it('opens with Ctrl K and closes with a second press', async () => {
    const { wrapper } = await mountAt('/overview', projectSession)
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    pressCtrlK()
    await flushPromises()
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true)
    pressCtrlK()
    await flushPromises()
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
  })

  it('opens with Ctrl K while focus is in a text input', async () => {
    const { wrapper } = await mountAt('/overview', projectSession)
    const field = document.createElement('input')
    document.body.append(field)
    field.focus()
    pressCtrlK(field)
    await flushPromises()
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true)
    field.remove()
  })

  it('stays closed while a dialog is open', async () => {
    const { wrapper } = await mountAt('/overview', projectSession)
    const dialog = document.createElement('section')
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-modal', 'true')
    document.body.append(dialog)
    pressCtrlK()
    await flushPromises()
    expect(wrapper.find('.nl-palette').exists()).toBe(false)
    dialog.remove()
  })

  it('opens from the title bar search button', async () => {
    const { wrapper } = await mountAt('/overview', projectSession)
    await wrapper.find('button.nl-titlebar__search').trigger('click')
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true)
  })
})

describe('App type health check', () => {
  it('checks once per session open, not on navigation', async () => {
    const { router } = await mountAt('/write', projectSession)
    expect(getTypeHealth).toHaveBeenCalledTimes(1)
    await router.push('/overview')
    await flushPromises()
    expect(getTypeHealth).toHaveBeenCalledTimes(1)
  })

  it('checks again when a new session opens and skips a group window', async () => {
    await mountAt('/write', projectSession)
    useSessionStore().info = { ...projectSession }
    await flushPromises()
    expect(getTypeHealth).toHaveBeenCalledTimes(2)
    useSessionStore().info = { ...groupSession }
    await flushPromises()
    expect(getTypeHealth).toHaveBeenCalledTimes(2)
  })
})
