import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { call } from '@/api/ipc'
import { pickCsvFile } from '@/api/projectFolder'
import type { SessionInfo } from '@/api/session'
import { useConfirmStore } from '@/stores/confirm'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import ProjectDangerSettingsView from './ProjectDangerSettingsView.vue'
import ProjectExportSettingsView from './ProjectExportSettingsView.vue'
import ProjectLocationSettingsView from './ProjectLocationSettingsView.vue'

vi.mock('@/api/ipc', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/ipc')>()),
  call: vi.fn(),
}))
vi.mock('@/api/projectFolder', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/projectFolder')>()),
  pickCsvFile: vi.fn(),
}))

const project: SessionInfo = {
  kind: 'project',
  path: '/books/灰港之夜',
  id: 'p1',
  name: '灰港之夜',
  groupStatus: 'attached',
  groupId: 'g1',
  groupFolder: '/books/灰港宇宙',
}

let info: SessionInfo
let openElsewhere = false
let preview: { types: string[]; calendars: { name: string; sameSettings: boolean }[] } = { types: [], calendars: [] }
const group = (id: string, name: string, missing = false) => ({ id, path: `/books/${name}`, name, lastOpened: 0, projectCount: 1, missing })
let groups = [group('g1', '灰港宇宙')]
const calls: { command: string; args?: unknown }[] = []

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('novelink.secondaryLanguage', 'off')
  setActivePinia(createPinia())
  vi.clearAllMocks()
  calls.length = 0
  info = { ...project }
  openElsewhere = false
  preview = { types: [], calendars: [] }
  groups = [group('g1', '灰港宇宙'), group('g2', '霧城'), group('g3', '遺失的群組', true)]
  vi.mocked(call).mockImplementation(async (command: string, args?: unknown) => {
    calls.push({ command, args })
    if (command === 'session_info') return { ...info }
    if (command === 'registry_projects') return []
    if (command === 'registry_groups') return groups
    if (command === 'project_open_elsewhere') return openElsewhere
    if (command === 'project_group_preview') return preview
    if (command === 'project_join_group' || command === 'project_change_group') {
      const folder = (args as { groupFolder: string }).groupFolder
      info = { ...info, groupStatus: 'attached', groupId: groups.find((g) => g.path === folder)!.id, groupFolder: folder }
      return { ...info }
    }
    if (command === 'project_leave_group') {
      info = { ...info, groupStatus: 'none', groupId: null, groupFolder: null }
      return { ...info }
    }
    if (['project_open_folder', 'project_export_entries', 'session_close', 'registry_forget_project', 'project_trash', 'undo_page_set'].includes(command)) return undefined
    throw new Error(`unexpected ${command}`)
  })
})

async function mountAt(path: string, component: object) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path, component },
      { path: '/projects', component: { template: '<p>projects</p>' } },
    ],
  })
  await router.push(path)
  await useSessionStore().hydrate()
  const wrapper = mount(component, { global: { plugins: [router] } })
  await flushPromises()
  return { wrapper, router }
}

const commands = () => calls.map((c) => c.command)

describe('群組與位置', () => {
  it('shows the group by name and the project folder, and opens the project folder', async () => {
    const { wrapper } = await mountAt('/settings/project/location', ProjectLocationSettingsView)
    const text = wrapper.text()
    expect(text).toContain('灰港宇宙')
    expect(text).not.toContain('/books/灰港宇宙')
    expect(text).toContain('/books/灰港之夜')
    await wrapper.get('button.nl-location__open').trigger('click')
    await flushPromises()
    expect(commands()).toContain('project_open_folder')
  })

  it('says when the project is in no group', async () => {
    info = { ...project, groupStatus: 'none', groupId: null, groupFolder: null }
    const { wrapper } = await mountAt('/settings/project/location', ProjectLocationSettingsView)
    expect(wrapper.text()).toContain('未加入群組')
  })

  it('says when the group file cannot be reached, and cannot leave it', async () => {
    info = { ...project, groupStatus: 'unavailable' }
    const { wrapper } = await mountAt('/settings/project/location', ProjectLocationSettingsView)
    expect(wrapper.text()).toContain('找不到群組檔案')
    const controls = wrapper.get('.nl-location__membership')
    expect(controls.attributes('aria-disabled')).toBe('true')
    expect(controls.attributes('inert')).toBeDefined()
  })

  it('leaves the group after one confirmation and shows the project on its own', async () => {
    const { wrapper } = await mountAt('/settings/project/location', ProjectLocationSettingsView)
    expect(wrapper.get('.nl-location__membership').attributes('aria-disabled')).toBeUndefined()
    await wrapper.get('button.nl-location__leave').trigger('click')
    const confirm = useConfirmStore()
    expect(confirm.request?.title).toContain('灰港宇宙')
    expect(confirm.request?.text).toContain('備份')
    expect(commands()).not.toContain('project_leave_group')
    confirm.answer(true)
    await flushPromises()
    expect(commands().filter((c) => c === 'project_leave_group')).toHaveLength(1)
    expect(useSessionStore().info?.groupId).toBeNull()
    expect(wrapper.text()).toContain('未加入群組')
    expect(wrapper.find('button.nl-location__leave').exists()).toBe(false)
    expect(useToastStore().current).toMatchObject({ kind: 'success' })
    expect(useToastStore().current?.text).toContain('灰港宇宙')
  })

  it('does not leave when the confirmation is cancelled', async () => {
    const { wrapper } = await mountAt('/settings/project/location', ProjectLocationSettingsView)
    await wrapper.get('button.nl-location__leave').trigger('click')
    useConfirmStore().answer(false)
    await flushPromises()
    expect(commands()).not.toContain('project_leave_group')
  })

  it('joins a chosen group after one confirmation', async () => {
    info = { ...project, groupStatus: 'none', groupId: null, groupFolder: null }
    const { wrapper } = await mountAt('/settings/project/location', ProjectLocationSettingsView)
    const options = wrapper.findAll('#location-group-pick option').map((o) => o.text())
    expect(options).toEqual(['灰港宇宙', '霧城'])
    await wrapper.get('#location-group-pick').setValue('/books/霧城')
    await wrapper.get('button.nl-location__join').trigger('click')
    const confirm = useConfirmStore()
    expect(confirm.request?.title).toContain('霧城')
    confirm.answer(true)
    await flushPromises()
    expect(calls.find((c) => c.command === 'project_join_group')!.args).toEqual({ groupFolder: '/books/霧城', mode: 'keep' })
    expect(useSessionStore().info?.groupId).toBe('g2')
    expect(wrapper.text()).toContain('霧城')
    expect(useToastStore().current).toMatchObject({ kind: 'success' })
  })

  it('changes to another group as one action with one confirmation', async () => {
    const { wrapper } = await mountAt('/settings/project/location', ProjectLocationSettingsView)
    const options = wrapper.findAll('#location-group-pick option').map((o) => o.text())
    expect(options).toEqual(['霧城'])
    await wrapper.get('button.nl-location__change').trigger('click')
    const confirm = useConfirmStore()
    expect(confirm.request?.title).toContain('灰港宇宙')
    expect(confirm.request?.title).toContain('霧城')
    confirm.answer(true)
    await flushPromises()
    expect(commands().filter((c) => c.startsWith('project_') && c.endsWith('_group'))).toEqual(['project_change_group'])
    expect(useSessionStore().info?.groupId).toBe('g2')
  })

  it('asks how to handle same-name types, listing them, and joins as chosen', async () => {
    info = { ...project, groupStatus: 'none', groupId: null, groupFolder: null }
    preview = { types: ['角色', '地點'], calendars: [] }
    const { wrapper } = await mountAt('/settings/project/location', ProjectLocationSettingsView)
    await wrapper.get('button.nl-location__join').trigger('click')
    await flushPromises()
    const confirm = useConfirmStore()
    expect(confirm.request?.text).toContain('角色、地點')
    expect(confirm.request?.text).toContain('形狀與顏色')
    expect(confirm.request?.choices?.map((c) => [c.value, !!c.disabled])).toEqual([['merge', false], ['keep', false]])
    confirm.pick('merge')
    await flushPromises()
    expect(calls.find((c) => c.command === 'project_join_group')!.args).toEqual({ groupFolder: '/books/灰港宇宙', mode: 'merge' })
  })

  it('changes nothing when the same-name question is cancelled', async () => {
    preview = { types: ['角色'], calendars: [] }
    const { wrapper } = await mountAt('/settings/project/location', ProjectLocationSettingsView)
    await wrapper.get('button.nl-location__change').trigger('click')
    await flushPromises()
    useConfirmStore().pick(null)
    await flushPromises()
    expect(commands()).not.toContain('project_change_group')
  })

  it('offers only merging when a calendar has the same name and settings', async () => {
    info = { ...project, groupStatus: 'none', groupId: null, groupFolder: null }
    preview = { types: [], calendars: [{ name: '星曆', sameSettings: true }] }
    const { wrapper } = await mountAt('/settings/project/location', ProjectLocationSettingsView)
    await wrapper.get('button.nl-location__join').trigger('click')
    await flushPromises()
    const confirm = useConfirmStore()
    expect(confirm.request?.text).toContain('星曆')
    expect(confirm.request?.choices?.find((c) => c.value === 'keep')?.disabled).toBe(true)
    expect(confirm.request?.choices?.[0].label).toContain('曆法')
    expect(confirm.request?.text).not.toContain('形狀')
    confirm.pick(null)
  })

  it('refuses at once, naming it, a calendar of the same name with other settings', async () => {
    info = { ...project, groupStatus: 'none', groupId: null, groupFolder: null }
    preview = { types: ['角色'], calendars: [{ name: '星曆', sameSettings: false }] }
    const { wrapper } = await mountAt('/settings/project/location', ProjectLocationSettingsView)
    await wrapper.get('button.nl-location__join').trigger('click')
    await flushPromises()
    expect(useConfirmStore().request).toBeNull()
    expect(useToastStore().current).toMatchObject({ kind: 'error' })
    expect(useToastStore().current?.text).toContain('星曆')
    expect(commands()).not.toContain('project_join_group')
  })

  it('explains a refusal found by the preview, before asking anything', async () => {
    info = { ...project, groupStatus: 'none', groupId: null, groupFolder: null }
    const { wrapper } = await mountAt('/settings/project/location', ProjectLocationSettingsView)
    vi.mocked(call).mockImplementation(async (command: string) => {
      calls.push({ command })
      if (command === 'project_group_preview') throw { code: 'holdsGroupData', message: '' }
      return []
    })
    await wrapper.get('button.nl-location__join').trigger('click')
    await flushPromises()
    expect(useConfirmStore().request).toBeNull()
    expect(useToastStore().current?.text).toContain('已經有這個群組的資料')
  })

  it('names the shared handles that refuse a join', async () => {
    info = { ...project, groupStatus: 'none', groupId: null, groupFolder: null }
    const { wrapper } = await mountAt('/settings/project/location', ProjectLocationSettingsView)
    vi.mocked(call).mockImplementation(async (command: string) => {
      calls.push({ command })
      if (command === 'project_group_preview') return { types: [], calendars: [] }
      if (command === 'project_join_group') throw { code: 'handleClash', message: '@Hero、@林' }
      return []
    })
    await wrapper.get('button.nl-location__join').trigger('click')
    useConfirmStore().answer(true)
    await flushPromises()
    expect(useToastStore().current).toMatchObject({ kind: 'error' })
    expect(useToastStore().current?.text).toContain('@Hero、@林')
    expect(useSessionStore().info?.groupId).toBeNull()
  })

  it('explains a join that the project cannot make because it once left that group', async () => {
    info = { ...project, groupStatus: 'none', groupId: null, groupFolder: null }
    const { wrapper } = await mountAt('/settings/project/location', ProjectLocationSettingsView)
    vi.mocked(call).mockImplementation(async (command: string) => {
      calls.push({ command })
      if (command === 'project_group_preview') return { types: [], calendars: [] }
      if (command === 'project_join_group') throw { code: 'holdsGroupData', message: '' }
      return []
    })
    await wrapper.get('button.nl-location__join').trigger('click')
    useConfirmStore().answer(true)
    await flushPromises()
    expect(useToastStore().current?.text).toContain('已經有這個群組的資料')
  })

  it('offers no group to pick when the list has no other group', async () => {
    groups = [group('g1', '灰港宇宙')]
    const { wrapper } = await mountAt('/settings/project/location', ProjectLocationSettingsView)
    expect(wrapper.find('#location-group-pick').exists()).toBe(false)
    expect(wrapper.find('button.nl-location__change').exists()).toBe(false)
    expect(wrapper.find('button.nl-location__leave').exists()).toBe(true)
  })

  it('dims the group controls while another window has the project open', async () => {
    openElsewhere = true
    const { wrapper } = await mountAt('/settings/project/location', ProjectLocationSettingsView)
    const controls = wrapper.get('.nl-location__membership')
    expect(controls.attributes('aria-disabled')).toBe('true')
    expect(controls.attributes('inert')).toBeDefined()
    expect(wrapper.text()).toContain('另一個視窗')
  })

  it('explains a refused leave in the status bar', async () => {
    const { wrapper } = await mountAt('/settings/project/location', ProjectLocationSettingsView)
    vi.mocked(call).mockImplementation(async (command: string) => {
      calls.push({ command })
      if (command === 'project_group_preview') return { types: [], calendars: [] }
      if (command === 'project_leave_group') throw { code: 'projectInUse', message: '' }
      return []
    })
    await wrapper.get('button.nl-location__leave').trigger('click')
    useConfirmStore().answer(true)
    await flushPromises()
    expect(useToastStore().current).toMatchObject({ kind: 'error' })
    expect(useToastStore().current?.text).toContain('另一個視窗')
    expect(useSessionStore().info?.groupId).toBe('g1')
  })
})

describe('別名與匯出', () => {
  it('exports to the chosen file with column titles in the interface language, and reports it', async () => {
    vi.mocked(pickCsvFile).mockResolvedValue('/tmp/灰港之夜.csv')
    const { wrapper } = await mountAt('/settings/project/export', ProjectExportSettingsView)
    await wrapper.get('button.nl-export__run').trigger('click')
    await flushPromises()
    expect(vi.mocked(pickCsvFile).mock.calls[0]![1]).toBe('灰港之夜.csv')
    const exported = calls.find((c) => c.command === 'project_export_entries')!.args as { file: string; labels: Record<string, string> }
    expect(exported.file).toBe('/tmp/灰港之夜.csv')
    expect(exported.labels).toMatchObject({ handle: '代號', alias: '別名', group: '群組' })
    expect(useToastStore().current?.text).toContain('/tmp/灰港之夜.csv')
  })

  it('writes nothing when the save dialog is cancelled', async () => {
    vi.mocked(pickCsvFile).mockResolvedValue(null)
    const { wrapper } = await mountAt('/settings/project/export', ProjectExportSettingsView)
    await wrapper.get('button.nl-export__run').trigger('click')
    await flushPromises()
    expect(commands()).not.toContain('project_export_entries')
  })
})

describe('危險區', () => {
  it('removes the project from the list after a confirmation, closing it first', async () => {
    const { wrapper, router } = await mountAt('/settings/project/danger', ProjectDangerSettingsView)
    await wrapper.get('button.nl-danger__forget').trigger('click')
    const confirm = useConfirmStore()
    expect(confirm.request?.requireText).toBeUndefined()
    confirm.answer(true)
    await flushPromises()
    expect(commands().indexOf('session_close')).toBeLessThan(commands().indexOf('registry_forget_project'))
    expect(calls.find((c) => c.command === 'registry_forget_project')!.args).toEqual({ id: 'p1' })
    expect(router.currentRoute.value.path).toBe('/projects')
  })

  it('moves the folder to the trash only after the project name is typed', async () => {
    const { wrapper, router } = await mountAt('/settings/project/danger', ProjectDangerSettingsView)
    await wrapper.get('button.nl-danger__trash').trigger('click')
    const confirm = useConfirmStore()
    expect(confirm.request?.requireText).toBe('灰港之夜')
    expect(confirm.request?.text).toContain('/books/灰港之夜')
    expect(confirm.request?.danger).toBe(true)
    confirm.answer(true)
    await flushPromises()
    expect(commands()).toContain('project_trash')
    expect(router.currentRoute.value.path).toBe('/projects')
  })

  it('explains a refused move and keeps the project open', async () => {
    vi.mocked(call).mockImplementation(async (command: string) => {
      calls.push({ command })
      if (command === 'project_group_preview') return { types: [], calendars: [] }
      if (command === 'session_info') return { ...info }
      if (command === 'project_trash') throw { code: 'projectInUse', message: '' }
      return []
    })
    const { wrapper, router } = await mountAt('/settings/project/danger', ProjectDangerSettingsView)
    await wrapper.get('button.nl-danger__trash').trigger('click')
    useConfirmStore().answer(true)
    await flushPromises()
    expect(useToastStore().current?.text).toContain('另一個視窗')
    vi.mocked(call).mockImplementation(async (command: string) => {
      if (command === 'session_info') return { ...info }
      if (command === 'project_trash') throw { code: 'projectFolderHasOtherFiles', message: '' }
      return []
    })
    await wrapper.get('button.nl-danger__trash').trigger('click')
    useConfirmStore().answer(true)
    await flushPromises()
    expect(useToastStore().current?.text).toContain('還有其他檔案')
    expect(router.currentRoute.value.path).toBe('/settings/project/danger')
  })

  it('does nothing when either confirmation is cancelled', async () => {
    const { wrapper } = await mountAt('/settings/project/danger', ProjectDangerSettingsView)
    await wrapper.get('button.nl-danger__trash').trigger('click')
    useConfirmStore().answer(false)
    await wrapper.get('button.nl-danger__forget').trigger('click')
    useConfirmStore().answer(false)
    await flushPromises()
    expect(commands().filter((c) => !['session_info', 'registry_groups', 'registry_projects'].includes(c))).toEqual([])
  })
})
