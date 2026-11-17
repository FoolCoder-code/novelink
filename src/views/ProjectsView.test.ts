import { createMemoryHistory, createRouter } from 'vue-router'
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pickFolder } from '@/api/dialog'
import {
  archiveRegistryProject,
  checkFolder,
  forgetRegistryGroup,
  forgetRegistryProject,
  listRegistryGroups,
  listRegistryProjects,
  scanFolder,
  type GroupRecord,
  type ProjectRecord,
  type ScanReport,
} from '@/api/registry'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import ProjectsView from './ProjectsView.vue'

vi.mock('@/api/registry')
vi.mock('@/api/session')
vi.mock('@/api/dialog')
vi.mock('@/components/projects/NewProjectDialog.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    default: defineComponent({
      name: 'NewProjectDialogStub',
      props: { open: Boolean, groups: { type: Array, default: () => [] } },
      emits: ['close', 'created'],
      setup(props, { emit }) {
        return () =>
          props.open
            ? h('div', { role: 'dialog' }, [h('button', { type: 'button', onClick: () => emit('created', 'group') }, 'stub-created')])
            : null
      },
    }),
  }
})

const now = Date.now()

function project(over: Partial<ProjectRecord> & Pick<ProjectRecord, 'id' | 'name'>): ProjectRecord {
  return {
    path: `/p/${over.id}`,
    groupId: null,
    archived: false,
    lastOpened: now - 1000,
    wordCount: 1000,
    entryCount: 3,
    missing: false,
    ...over,
  }
}

const groups: GroupRecord[] = [
  { id: 'g1', path: '/g/world', name: '灰港宇宙', lastOpened: now, projectCount: 2, missing: false },
]

const projects: ProjectRecord[] = [
  project({ id: 'p1', name: '灰港之夜', groupId: 'g1', lastOpened: now - 3000 }),
  project({ id: 'p2', name: '潮間帶', groupId: 'g1', lastOpened: now - 1000 }),
  project({ id: 'p3', name: '鐘樓遺事', lastOpened: now - 2000 }),
  project({ id: 'p4', name: '封存的稿', archived: true, lastOpened: now - 4000 }),
]

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: ['/overview', '/group/overview', '/group/db', '/group/timeline', '/group/settings', '/projects'].map(
      (path) => ({ path, component: { render: () => null } }),
    ),
  })
}

async function mountView(seed: ProjectRecord[] = projects, seedGroups: GroupRecord[] = groups) {
  vi.mocked(listRegistryProjects).mockResolvedValue(seed)
  vi.mocked(listRegistryGroups).mockResolvedValue(seedGroups)
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = makeRouter()
  await router.push('/projects')
  const session = useSessionStore()
  const openProject = vi.spyOn(session, 'openProject').mockResolvedValue(true)
  const openGroup = vi.spyOn(session, 'openGroup').mockResolvedValue(true)
  const wrapper = mount(ProjectsView, { global: { plugins: [pinia, router] } })
  mounted.push(wrapper)
  await flushPromises()
  return { wrapper, router, pinia, openProject, openGroup }
}

// Mounted views keep window listeners, so every test unmounts what it mounted.
const mounted: VueWrapper[] = []

function unmountTracked(wrapper: VueWrapper) {
  wrapper.unmount()
  mounted.splice(mounted.indexOf(wrapper), 1)
}

function names(wrapper: VueWrapper): string[] {
  return wrapper.findAll('.pc__open, .pc__name').map((el) => el.text())
}

function cardMenu(wrapper: VueWrapper, name: string) {
  const card = wrapper.findAll('article').find((a) => a.text().includes(name))!
  return card.get('[aria-label="更多動作 More actions"]')
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
})

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
})

describe('ProjectsView layout', () => {
  it('loads the registry on mount and renders group and ungrouped sections with counts', async () => {
    const { wrapper } = await mountView()
    expect(listRegistryProjects).toHaveBeenCalled()
    expect(wrapper.get('h1').text()).toBe('專案 Projects')
    expect(wrapper.get('section[aria-label="灰港宇宙"] h2').text()).toBe('灰港宇宙')
    expect(wrapper.get('section[aria-label="灰港宇宙"]').text()).toContain('2 專案')
    expect(wrapper.get('[aria-labelledby="pv-ungrouped"]').text()).toContain('1 專案')
  })

  it('leaves the ungrouped section unboxed and ends its card grid with a new-project tile', async () => {
    const { wrapper } = await mountView()
    expect(wrapper.get('.pv__ungrouped').classes()).not.toContain('pv__box')
    await wrapper.get('.pv__add').trigger('click')
    expect(wrapper.findComponent({ name: 'NewProjectDialogStub' }).props('open')).toBe(true)
  })

  it('keeps the archived section collapsed until expanded', async () => {
    const { wrapper } = await mountView()
    expect(wrapper.find('#pv-archived').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('封存的稿')
    await wrapper.get('button[aria-controls="pv-archived"]').trigger('click')
    expect(wrapper.get('#pv-archived').text()).toContain('封存的稿')
  })

  it('filters by name case-insensitively', async () => {
    const { wrapper } = await mountView([project({ id: 'a', name: 'Alpha Night' }), project({ id: 'b', name: 'Beta' })])
    await wrapper.get('input[aria-label="搜尋專案 Search projects"]').setValue('ALPHA')
    expect(names(wrapper)).toEqual(['Alpha Night'])
  })

  it('sorts by name when the sort control changes', async () => {
    const { wrapper } = await mountView([
      project({ id: 'a', name: '潮間帶', lastOpened: now - 5000 }),
      project({ id: 'b', name: '鐘樓遺事', lastOpened: now - 1000 }),
    ])
    expect(names(wrapper)).toEqual(['鐘樓遺事', '潮間帶'])
    await wrapper.get('select[aria-label="排序 Sort"]').setValue('name')
    expect((wrapper.get('select[aria-label="排序 Sort"]').element as HTMLSelectElement).value).toBe('name')
    expect(names(wrapper)).toEqual(['潮間帶', '鐘樓遺事'])
  })

  it('shows a flat list when grouping is off', async () => {
    const { wrapper } = await mountView()
    await wrapper.get('select[aria-label="分組 Group"]').setValue('none')
    expect((wrapper.get('select[aria-label="分組 Group"]').element as HTMLSelectElement).value).toBe('none')
    expect(wrapper.find('[aria-label="灰港宇宙"]').exists()).toBe(false)
    expect(wrapper.find('[aria-labelledby="pv-ungrouped"]').exists()).toBe(false)
    expect(names(wrapper)).toContain('潮間帶')
  })

  it('switches between cards and a list with the view tabs', async () => {
    const { wrapper } = await mountView()
    expect(wrapper.find('.pv__list.cards').exists()).toBe(true)
    await wrapper.get('[role="tab"][aria-label="清單 List"], [role="tab"]:nth-of-type(2)').trigger('click')
    expect(wrapper.find('.pv__list.list').exists()).toBe(true)
    expect(wrapper.find('.pv__list.cards').exists()).toBe(false)
  })

  it('shows the empty state when there are no projects and no groups', async () => {
    const { wrapper } = await mountView([], [])
    expect(wrapper.text()).toContain('尚無專案')
  })

  it('renders a group header even when the group holds no projects', async () => {
    const empty: GroupRecord = { id: 'g2', path: '/g/empty', name: '空群組', lastOpened: now, projectCount: 0, missing: false }
    const { wrapper } = await mountView([], [empty])
    expect(wrapper.get('section[aria-label="空群組"] h2').text()).toBe('空群組')
    expect(wrapper.get('section[aria-label="空群組"]').text()).toContain('0 專案')
    expect(wrapper.text()).not.toContain('尚無專案')
  })

  it('hides groups without matches while a search query is active', async () => {
    const empty: GroupRecord = { id: 'g2', path: '/g/empty', name: '空群組', lastOpened: now, projectCount: 0, missing: false }
    const { wrapper } = await mountView(projects, [...groups, empty])
    expect(wrapper.find('section[aria-label="空群組"]').exists()).toBe(true)
    await wrapper.get('input[aria-label="搜尋專案 Search projects"]').setValue('鐘樓')
    expect(wrapper.find('section[aria-label="空群組"]').exists()).toBe(false)
    expect(wrapper.find('section[aria-label="灰港宇宙"]').exists()).toBe(false)
  })

  it('renders exactly one primary button', async () => {
    const { wrapper } = await mountView()
    expect(wrapper.findAll('[data-ui="button:primary"]')).toHaveLength(1)
  })

  it('opens the new project dialog from the New button', async () => {
    const { wrapper } = await mountView()
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    await wrapper.get('[data-ui="button:primary"]').trigger('click')
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true)
  })

  it('marks the project matching the open session as current', async () => {
    const { wrapper } = await mountView()
    useSessionStore().info = { kind: 'project', path: '/p/p2', id: 'p2', name: '潮間帶', groupStatus: 'none', groupId: null, groupFolder: null }
    await flushPromises()
    const dots = wrapper.findAll('article [data-ui="status"][data-state="open"]')
    expect(dots).toHaveLength(1)
    expect(dots[0].element.closest('article')?.textContent).toContain('潮間帶')
  })

  it('shows the legend beside the search with the same mark for each state as the cards', async () => {
    const { wrapper } = await mountView()
    const items = wrapper.findAll('.pv__legend-item')
    expect(items.map((item) => item.text())).toEqual(['使用中 In use', '未開啟 Not open', '找不到 Missing'])
    expect(items.map((item) => item.get('[data-ui="status"]').attributes('data-state'))).toEqual(['open', 'closed', 'missing'])
    expect(wrapper.get('.pv__find').find('.pv__search').exists()).toBe(true)
    expect(wrapper.get('.pv__find').find('.pv__legend').exists()).toBe(true)
  })

  it('shows a group as in use when the open project belongs to that group', async () => {
    const { wrapper } = await mountView()
    const group = () => wrapper.get('section[aria-label="灰港宇宙"] [data-ui="status"]')
    expect(group().attributes('data-state')).toBe('closed')
    useSessionStore().info = { kind: 'project', path: '/p/p1', id: 'p1', name: '灰港之夜', groupStatus: 'attached', groupId: 'g1', groupFolder: '/g/world' }
    await flushPromises()
    expect(group().attributes('data-state')).toBe('open')
  })

  it('shows a group as in use when the open session is that group', async () => {
    const { wrapper } = await mountView()
    useSessionStore().info = { kind: 'group', path: '/g/world', id: 'g1', name: '灰港宇宙', groupStatus: null, groupId: null, groupFolder: null }
    await flushPromises()
    expect(wrapper.get('section[aria-label="灰港宇宙"] [data-ui="status"]').attributes('data-state')).toBe('open')
  })
})

describe('ProjectsView flows', () => {
  const folderOk = { hasDatabase: true, kind: 'project', id: 'p1', name: '灰港之夜' }

  beforeEach(() => {
    vi.mocked(archiveRegistryProject).mockResolvedValue()
    vi.mocked(forgetRegistryProject).mockResolvedValue()
  })

  it('opens a card and navigates to overview', async () => {
    const { wrapper, router, openProject } = await mountView()
    await wrapper.findAll('button.pc__open').find((b) => b.text() === '鐘樓遺事')!.trigger('click')
    await flushPromises()
    expect(openProject).toHaveBeenCalledWith('/p/p3')
    expect(router.currentRoute.value.path).toBe('/overview')
  })

  it('opens a project from the open-folder dialog', async () => {
    const { wrapper, router, openProject } = await mountView()
    vi.mocked(pickFolder).mockResolvedValue('/new/folder')
    vi.mocked(checkFolder).mockResolvedValue({ ...folderOk, id: 'new' })
    await wrapper.findAll('button').find((b) => b.text().startsWith('開啟資料夾'))!.trigger('click')
    await flushPromises()
    expect(pickFolder).toHaveBeenCalledWith('開啟資料夾 Open folder')
    expect(openProject).toHaveBeenCalledWith('/new/folder')
    expect(router.currentRoute.value.path).toBe('/overview')
  })

  it('opens a group from the open-folder dialog and navigates to group overview', async () => {
    const { wrapper, router, openGroup } = await mountView()
    vi.mocked(pickFolder).mockResolvedValue('/g/new')
    vi.mocked(checkFolder).mockResolvedValue({ hasDatabase: true, kind: 'group', id: 'g9', name: '新群組' })
    await wrapper.findAll('button').find((b) => b.text().startsWith('開啟資料夾'))!.trigger('click')
    await flushPromises()
    expect(openGroup).toHaveBeenCalledWith('/g/new')
    expect(router.currentRoute.value.path).toBe('/group/overview')
  })

  it('toasts when the folder has no database', async () => {
    const { wrapper, openProject } = await mountView()
    vi.mocked(pickFolder).mockResolvedValue('/empty')
    vi.mocked(checkFolder).mockResolvedValue({ hasDatabase: false, kind: null, id: null, name: null })
    await wrapper.findAll('button').find((b) => b.text().startsWith('開啟資料夾'))!.trigger('click')
    await flushPromises()
    expect(useToastStore().current).toMatchObject({ text: '這個資料夾沒有 Novelink 專案或群組 This folder has no Novelink project or group', kind: 'error' })
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(openProject).not.toHaveBeenCalled()
  })

  it('does nothing when the folder dialog is cancelled', async () => {
    const { wrapper, openProject, openGroup } = await mountView()
    vi.mocked(pickFolder).mockResolvedValue(null)
    await wrapper.findAll('button').find((b) => b.text().startsWith('開啟資料夾'))!.trigger('click')
    await flushPromises()
    expect(checkFolder).not.toHaveBeenCalled()
    expect(openProject).not.toHaveBeenCalled()
    expect(openGroup).not.toHaveBeenCalled()
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('toasts IPC errors without throwing', async () => {
    const { wrapper } = await mountView()
    vi.mocked(pickFolder).mockResolvedValue('/bad')
    vi.mocked(checkFolder).mockRejectedValue({ code: 'invalid', message: '資料夾無法讀取' })
    await wrapper.findAll('button').find((b) => b.text().startsWith('開啟資料夾'))!.trigger('click')
    await flushPromises()
    expect(useToastStore().current).toMatchObject({ text: '資料夾無法讀取', kind: 'error' })
  })

  it('opens a group section action and navigates to its page', async () => {
    const { wrapper, router, openGroup } = await mountView()
    const dbButton = wrapper.get('section[aria-label="灰港宇宙"]').findAll('button').find((b) => b.text() === '設定庫 DB')!
    await dbButton.trigger('click')
    await flushPromises()
    expect(openGroup).toHaveBeenCalledWith('/g/world')
    expect(router.currentRoute.value.path).toBe('/group/db')
  })

  it('stays put when opening a card is cancelled', async () => {
    const { wrapper, router, openProject } = await mountView()
    openProject.mockResolvedValue(false)
    await wrapper.findAll('button.pc__open').find((b) => b.text() === '鐘樓遺事')!.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/projects')
  })

  it('stays put when opening a folder is cancelled', async () => {
    const { wrapper, router, openProject } = await mountView()
    openProject.mockResolvedValue(false)
    vi.mocked(pickFolder).mockResolvedValue('/new/folder')
    vi.mocked(checkFolder).mockResolvedValue({ ...folderOk, id: 'new' })
    await wrapper.findAll('button').find((b) => b.text().startsWith('開啟資料夾'))!.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/projects')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('stays put when opening a group from the folder dialog is cancelled', async () => {
    const { wrapper, router, openGroup } = await mountView()
    openGroup.mockResolvedValue(false)
    vi.mocked(pickFolder).mockResolvedValue('/g/new')
    vi.mocked(checkFolder).mockResolvedValue({ hasDatabase: true, kind: 'group', id: 'g9', name: '新群組' })
    await wrapper.findAll('button').find((b) => b.text().startsWith('開啟資料夾'))!.trigger('click')
    await flushPromises()
    expect(openGroup).toHaveBeenCalledWith('/g/new')
    expect(router.currentRoute.value.path).toBe('/projects')
  })

  it('stays put when opening a group header is cancelled', async () => {
    const { wrapper, router, openGroup } = await mountView()
    openGroup.mockResolvedValue(false)
    const dbButton = wrapper.get('section[aria-label="灰港宇宙"]').findAll('button').find((b) => b.text() === '設定庫 DB')!
    await dbButton.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/projects')
  })

  it('archives a project, calls the API and reloads', async () => {
    const { wrapper } = await mountView()
    vi.mocked(listRegistryProjects).mockClear()
    await cardMenu(wrapper, '灰港之夜').trigger('click')
    await wrapper.findAll('[role="menuitem"]')[0].trigger('click')
    await flushPromises()
    expect(archiveRegistryProject).toHaveBeenCalledWith('p1', true)
    expect(listRegistryProjects).toHaveBeenCalledTimes(1)
  })

  it('forgets a project from the menu, calls the API and reloads', async () => {
    const { wrapper } = await mountView()
    vi.mocked(listRegistryProjects).mockClear()
    await cardMenu(wrapper, '灰港之夜').trigger('click')
    await wrapper.findAll('[role="menuitem"]')[1].trigger('click')
    await flushPromises()
    expect(forgetRegistryProject).toHaveBeenCalledWith('p1')
    expect(listRegistryProjects).toHaveBeenCalledTimes(1)
  })

  it('missing card cannot open and can be relocated to the same project', async () => {
    const missing = project({ id: 'm1', name: '失蹤的稿', missing: true })
    const { wrapper, openProject, router } = await mountView([missing], [])
    expect(wrapper.get('.pc__title').text()).not.toContain('找不到')
    expect(wrapper.get('article [data-ui="status"]').attributes('aria-label')).toBe('找不到 Missing')
    expect(wrapper.find('button.pc__open').exists()).toBe(false)

    vi.mocked(pickFolder).mockResolvedValue('/moved')
    vi.mocked(checkFolder).mockResolvedValue({ hasDatabase: true, kind: 'project', id: 'm1', name: '失蹤的稿' })
    await wrapper.findAll('button').find((b) => b.text() === '重新定位 Locate')!.trigger('click')
    await flushPromises()
    expect(openProject).toHaveBeenCalledWith('/moved')
    expect(router.currentRoute.value.path).toBe('/overview')
  })

  it('toasts when the relocated folder is a different project', async () => {
    const missing = project({ id: 'm1', name: '失蹤的稿', missing: true })
    const { wrapper, openProject } = await mountView([missing], [])
    vi.mocked(pickFolder).mockResolvedValue('/other')
    vi.mocked(checkFolder).mockResolvedValue({ hasDatabase: true, kind: 'project', id: 'zzz', name: '別的' })
    await wrapper.findAll('button').find((b) => b.text() === '重新定位 Locate')!.trigger('click')
    await flushPromises()
    expect(useToastStore().current?.text).toBe('這個資料夾不是「失蹤的稿」 This folder is not "失蹤的稿"')
    expect(openProject).not.toHaveBeenCalled()
  })

  it('creates from the dialog without navigating or opening, then reloads the registry', async () => {
    const { wrapper, router, openProject, openGroup } = await mountView()
    vi.mocked(listRegistryProjects).mockClear()
    await wrapper.get('[data-ui="button:primary"]').trigger('click')
    await wrapper.get('[role="dialog"] button').trigger('click')
    await flushPromises()
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(router.currentRoute.value.path).toBe('/projects')
    expect(openProject).not.toHaveBeenCalled()
    expect(openGroup).not.toHaveBeenCalled()
    expect(listRegistryProjects).toHaveBeenCalledTimes(1)
  })

  it('toasts an archive failure from the registry', async () => {
    const { wrapper } = await mountView()
    vi.mocked(archiveRegistryProject).mockRejectedValue({ code: 'io', message: '封存失敗' })
    await cardMenu(wrapper, '灰港之夜').trigger('click')
    await wrapper.findAll('[role="menuitem"]')[0].trigger('click')
    await flushPromises()
    expect(useToastStore().current).toMatchObject({ text: '封存失敗', kind: 'error' })
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('locates a missing group and opens it from its header', async () => {
    const missing: GroupRecord = { ...groups[0], missing: true }
    const { wrapper, openGroup, router } = await mountView([], [missing])
    vi.mocked(pickFolder).mockResolvedValue('/moved-group')
    vi.mocked(checkFolder).mockResolvedValue({ hasDatabase: true, kind: 'group', id: 'g1', name: '灰港宇宙' })
    await wrapper.findAll('button').find((b) => b.text() === '重新定位 Locate')!.trigger('click')
    await flushPromises()
    expect(openGroup).toHaveBeenCalledWith('/moved-group')
    expect(router.currentRoute.value.path).toBe('/group/overview')
  })

  it('toasts when the relocated folder is a different group', async () => {
    const missing: GroupRecord = { ...groups[0], missing: true }
    const { wrapper, openGroup } = await mountView([], [missing])
    vi.mocked(pickFolder).mockResolvedValue('/other-group')
    vi.mocked(checkFolder).mockResolvedValue({ hasDatabase: true, kind: 'group', id: 'zzz', name: '別的群組' })
    await wrapper.findAll('button').find((b) => b.text() === '重新定位 Locate')!.trigger('click')
    await flushPromises()
    expect(useToastStore().current?.text).toBe('這個資料夾不是「灰港宇宙」 This folder is not "灰港宇宙"')
    expect(openGroup).not.toHaveBeenCalled()
  })

  it('removes a missing group from the list without touching its files', async () => {
    const missing: GroupRecord = { ...groups[0], missing: true }
    const { wrapper } = await mountView([], [missing])
    vi.mocked(listRegistryGroups).mockClear()
    await wrapper.findAll('button').find((b) => b.text() === '從清單移除（資料夾與專案保留） Remove from list (folder and projects kept)')!.trigger('click')
    await flushPromises()
    expect(forgetRegistryGroup).toHaveBeenCalledWith('g1')
    expect(listRegistryGroups).toHaveBeenCalledTimes(1)
  })

  it('removes a healthy group from its menu, calls the API and reloads', async () => {
    const { wrapper } = await mountView()
    vi.mocked(listRegistryGroups).mockClear()
    const section = wrapper.get('section[aria-label="灰港宇宙"]')
    await section.get('[aria-label="更多動作 More actions"]').trigger('click')
    await section.get('[role="menuitem"]').trigger('click')
    await flushPromises()
    expect(forgetRegistryGroup).toHaveBeenCalledWith('g1')
    expect(listRegistryGroups).toHaveBeenCalledTimes(1)
  })

  it('shows a newly created group in the list without reopening the view', async () => {
    const { wrapper } = await mountView()
    const created: GroupRecord = { id: 'g2', path: '/g/new', name: '新群組', lastOpened: now, projectCount: 0, missing: false }
    vi.mocked(listRegistryGroups).mockResolvedValue([...groups, created])
    await wrapper.get('[data-ui="button:primary"]').trigger('click')
    await wrapper.get('[role="dialog"] button').trigger('click')
    await flushPromises()
    expect(wrapper.get('section[aria-label="新群組"]').text()).toContain('新群組')
  })

  it('toasts a registry load failure on mount', async () => {
    vi.mocked(listRegistryGroups).mockResolvedValue([])
    vi.mocked(listRegistryProjects).mockRejectedValue({ code: 'io', message: '讀取失敗' })
    const pinia = createPinia()
    setActivePinia(pinia)
    const router = makeRouter()
    await router.push('/projects')
    const wrapper = mount(ProjectsView, { global: { plugins: [pinia, router] } })
    mounted.push(wrapper)
    await flushPromises()
    expect(useToastStore().current).toMatchObject({ text: '讀取失敗', kind: 'error' })
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })
})

describe('ProjectsView reload on enter', () => {
  it('reloads the list each time the view is entered', async () => {
    const { wrapper, router, pinia } = await mountView()
    unmountTracked(wrapper)
    await router.push('/overview')
    vi.mocked(listRegistryProjects).mockClear()

    const again = mount(ProjectsView, { global: { plugins: [pinia, router] } })
    mounted.push(again)
    await flushPromises()
    expect(listRegistryProjects).toHaveBeenCalledTimes(1)
    expect(again.text()).toContain('灰港之夜')
  })
})

describe('ProjectsView refresh', () => {
  const setVisibility = (state: DocumentVisibilityState) =>
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: state })
  const focusWindow = () => window.dispatchEvent(new Event('focus'))
  const settle = (ms = 500) => vi.advanceTimersByTimeAsync(ms)
  let view: VueWrapper

  beforeEach(async () => {
    setVisibility('visible')
    ;({ wrapper: view } = await mountView())
    vi.useFakeTimers()
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('reloads when the window regains focus', async () => {
    focusWindow()
    await settle()
    expect(listRegistryProjects).toHaveBeenCalledTimes(1)
    expect(listRegistryGroups).toHaveBeenCalledTimes(1)
  })

  it('reloads when the document becomes visible and ignores hiding', async () => {
    setVisibility('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    await settle()
    expect(listRegistryProjects).not.toHaveBeenCalled()

    setVisibility('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    await settle()
    expect(listRegistryProjects).toHaveBeenCalledTimes(1)
  })

  it('debounces a burst of focus events into one reload', async () => {
    focusWindow()
    await settle(300)
    focusWindow()
    await settle(300)
    focusWindow()
    await settle(499)
    expect(listRegistryProjects).not.toHaveBeenCalled()
    await settle(1)
    expect(listRegistryProjects).toHaveBeenCalledTimes(1)
  })

  it('skips the reload while another list load is in flight', async () => {
    vi.mocked(listRegistryProjects).mockReturnValueOnce(new Promise<ProjectRecord[]>(() => {}))
    focusWindow()
    await settle()
    expect(listRegistryProjects).toHaveBeenCalledTimes(1)

    focusWindow()
    await settle()
    expect(listRegistryProjects).toHaveBeenCalledTimes(1)
  })

  it('skips the reload while a folder scan is running', async () => {
    vi.mocked(pickFolder).mockResolvedValue('/scan')
    vi.mocked(scanFolder).mockReturnValue(new Promise<ScanReport>(() => {}))
    await view.findAll('button').find((b) => b.text().startsWith('搜尋子目錄'))!.trigger('click')
    await settle(0)
    expect(view.text()).toContain('搜尋中')

    focusWindow()
    await settle()
    expect(listRegistryProjects).not.toHaveBeenCalled()
  })

  it('drops a queued reload and stops listening after unmount', async () => {
    focusWindow()
    unmountTracked(view)
    focusWindow()
    document.dispatchEvent(new Event('visibilitychange'))
    await settle()
    expect(listRegistryProjects).not.toHaveBeenCalled()
  })
})

describe('ProjectsView subfolder search', () => {
  const item = (id: string, isNew: boolean) => ({ id, name: id, path: `/s/${id}`, isNew })
  const report = (over: Partial<ScanReport> = {}): ScanReport => ({
    projects: [],
    groups: [],
    skipped: 0,
    errors: 0,
    truncated: false,
    ...over,
  })
  const scanButton = (wrapper: VueWrapper) =>
    wrapper.findAll('button').find((b) => b.text().startsWith('搜尋子目錄') || b.text().startsWith('搜尋中'))!

  beforeEach(() => {
    vi.mocked(pickFolder).mockResolvedValue('/scan')
  })

  it('does nothing when the folder dialog is cancelled', async () => {
    const { wrapper, openProject } = await mountView()
    vi.mocked(pickFolder).mockResolvedValue(null)
    vi.mocked(listRegistryProjects).mockClear()
    await scanButton(wrapper).trigger('click')
    await flushPromises()
    expect(pickFolder).toHaveBeenCalledWith('搜尋子目錄 Search subdirectory')
    expect(scanFolder).not.toHaveBeenCalled()
    expect(listRegistryProjects).not.toHaveBeenCalled()
    expect(useToastStore().current).toBeNull()
    expect(openProject).not.toHaveBeenCalled()
  })

  it('scans, reloads and summarizes found items as success', async () => {
    const { wrapper, openProject } = await mountView()
    vi.mocked(scanFolder).mockResolvedValue(
      report({ projects: [item('a', true), item('b', false)], groups: [item('g', true)] }),
    )
    vi.mocked(listRegistryProjects).mockClear()
    await scanButton(wrapper).trigger('click')
    await flushPromises()
    expect(scanFolder).toHaveBeenCalledWith('/scan')
    expect(listRegistryProjects).toHaveBeenCalledTimes(1)
    expect(useToastStore().current).toMatchObject({
      text: '找到 2 個專案、1 個群組（新加入 2 個）。 Found 2 projects and 1 groups (2 new).',
      kind: 'success',
    })
    expect(openProject).not.toHaveBeenCalled()
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
  })

  it('appends skipped and unreadable counts', async () => {
    const { wrapper } = await mountView()
    vi.mocked(scanFolder).mockResolvedValue(report({ projects: [item('a', false)], skipped: 3, errors: 1 }))
    await scanButton(wrapper).trigger('click')
    await flushPromises()
    expect(useToastStore().current?.text).toBe('找到 1 個專案、0 個群組（新加入 0 個）。 Found 1 projects and 0 groups (0 new). 略過 3 個，無法讀取 1 個。 Skipped 3, unreadable 1.')
  })

  it('appends the truncation note', async () => {
    const { wrapper } = await mountView()
    vi.mocked(scanFolder).mockResolvedValue(report({ groups: [item('g', true)], truncated: true }))
    await scanButton(wrapper).trigger('click')
    await flushPromises()
    expect(useToastStore().current?.text).toBe(
      '找到 0 個專案、1 個群組（新加入 1 個）。 Found 0 projects and 1 groups (1 new). 已達搜尋上限，結果可能不完整。 Search limit reached; results may be incomplete.',
    )
  })

  it('reports nothing found as info', async () => {
    const { wrapper } = await mountView()
    vi.mocked(scanFolder).mockResolvedValue(report())
    await scanButton(wrapper).trigger('click')
    await flushPromises()
    expect(useToastStore().current).toMatchObject({ text: '沒有找到 Novelink 專案或群組。 No Novelink projects or groups found.', kind: 'info' })
  })

  it('shows a pending label and disables the button while scanning', async () => {
    const { wrapper } = await mountView()
    vi.mocked(scanFolder).mockReturnValue(new Promise(() => {}))
    await scanButton(wrapper).trigger('click')
    await flushPromises()
    const pending = wrapper.findAll('button').find((b) => b.text().startsWith('搜尋中'))!
    expect(pending.text()).toBe('搜尋中… Searching…')
    expect(pending.attributes('disabled')).toBeDefined()
  })

  it('toasts a scan failure', async () => {
    const { wrapper } = await mountView()
    vi.mocked(scanFolder).mockRejectedValue({ code: 'io', message: '掃描失敗' })
    await scanButton(wrapper).trigger('click')
    await flushPromises()
    expect(useToastStore().current).toMatchObject({ text: '掃描失敗', kind: 'error' })
    expect(scanButton(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('keeps the search button secondary and the page to one primary button', async () => {
    const { wrapper } = await mountView()
    expect(scanButton(wrapper).attributes('data-ui')).toBe('button:secondary')
    expect(wrapper.findAll('[data-ui="button:primary"]')).toHaveLength(1)
  })
})
