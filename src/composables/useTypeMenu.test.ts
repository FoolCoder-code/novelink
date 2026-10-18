import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { defineComponent, h } from 'vue'
import { listRegistryProjects, type ProjectRecord } from '@/api/registry'
import type { SessionInfo } from '@/api/session'
import { getTypeCounts } from '@/api/summary'
import { createEntry, deleteType, listTypes, type EffectiveType } from '@/api/world'
import type { MenuItem, MenuRow } from '@/composables/menuModel'
import { useConfirmStore } from '@/stores/confirm'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import { useTypeMenu } from './useTypeMenu'

vi.mock('@/api/registry')
vi.mock('@/api/summary')
vi.mock('@/api/world')

const projectInfo: SessionInfo = {
  kind: 'project',
  path: '/p/novel',
  id: 'p1',
  name: '長篇 Novel',
  groupStatus: 'attached',
  groupId: 'g1',
  groupFolder: '/g/world',
}

const groupInfo: SessionInfo = {
  kind: 'group',
  path: '/g/world',
  id: 'g1',
  name: '世界 World',
  groupStatus: null,
  groupId: null,
  groupFolder: null,
}

function typeOf(id: string, source: EffectiveType['source']): EffectiveType {
  return { entryType: { id, name: `類型 ${id}`, color: 'entity-character', shape: 'circle', sort: 0, systemKey: null, undeletable: false }, source }
}

function record(id: string): ProjectRecord {
  return {
    id,
    path: `/p/${id}`,
    name: `專案 ${id}`,
    groupId: 'g1',
    archived: false,
    lastOpened: 0,
    wordCount: null,
    entryCount: null,
    missing: false,
  }
}

const stub = { render: () => null }
let router: Router

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/db', component: stub },
      { path: '/db/:typeId', component: stub },
      { path: '/db/:typeId/slots', component: stub },
      { path: '/db/:typeId/:entryId', component: stub },
      { path: '/group/db', component: stub },
      { path: '/group/db/:typeId', component: stub },
      { path: '/group/db/:typeId/slots', component: stub },
      { path: '/group/db/:typeId/:entryId', component: stub },
    ],
  })
}

interface SetupOptions {
  path: string
  info: SessionInfo
  types: EffectiveType[]
  counts?: Record<string, number>
  projects?: ProjectRecord[]
  groupTypes?: string[]
}

async function setup({ path, info, types, counts = {}, projects = [], groupTypes = [] }: SetupOptions) {
  setActivePinia(createPinia())
  router = makeRouter()
  useSessionStore().info = info
  const db = useDbStore()
  db.types = types
  db.counts = counts
  vi.mocked(listTypes).mockResolvedValue(types)
  vi.mocked(getTypeCounts).mockResolvedValue([])
  vi.mocked(listRegistryProjects).mockResolvedValue(projects)
  vi.spyOn(db, 'isGroupType').mockImplementation((id) => groupTypes.includes(id))
  await router.push(path)
  let api!: ReturnType<typeof useTypeMenu>
  const Host = defineComponent({
    setup: () => {
      api = useTypeMenu()
      return () => h('div')
    },
  })
  mount(Host, { global: { plugins: [router] } })
  await flushPromises()
  return { api, db, confirm: useConfirmStore(), toast: useToastStore() }
}

// Rows as a compact string: a menu id, or '|' for a divider.
function shape(rows: MenuRow[]): string[] {
  return rows.map((row) => ('separator' in row ? '|' : row.id))
}

function itemOf(rows: MenuRow[], id: MenuItem['id']): MenuItem {
  const found = rows.find((row): row is MenuItem => !('separator' in row) && row.id === id)
  if (!found) throw new Error(`no ${id} item`)
  return found
}

const SHARED = ['newEntry', '|', 'copyHandle', 'slots', 'switchView', '|', 'rename', 'move', '|', 'delete']

const own = typeOf('own', 'own')
const groupType = typeOf('grp', 'group')

beforeEach(() => {
  vi.resetAllMocks()
})

describe('useTypeMenu items', () => {
  it('lists the shared items in the shared order for an own type', async () => {
    const { api } = await setup({ path: '/db/own', info: projectInfo, types: [own] })
    expect(shape(api.itemsFor(own))).toEqual(SHARED)
  })

  it('disables copy handle, rename and move for a type, since types have none of them here', async () => {
    const { api } = await setup({ path: '/db/own', info: projectInfo, types: [own] })
    const rows = api.itemsFor(own)
    expect(itemOf(rows, 'copyHandle').disabledReason).toBe('類型沒有代號 Types have no handle')
    expect(itemOf(rows, 'rename').disabledReason).toBe('目前不能在這裡修改類型名稱 Type names cannot be changed here yet')
    expect(itemOf(rows, 'move').disabledReason).toBe(
      '類型不能在專案與群組之間移動 Types cannot be moved between project and group',
    )
  })

  it('disables the switch for an own project type, which has no group copy', async () => {
    const { api } = await setup({ path: '/db/own', info: projectInfo, types: [own], projects: [record('p1')] })
    expect(itemOf(api.itemsFor(own), 'switchView').disabledReason).toBe(
      '此類型不在群組中，沒有群組 View This type is not in the group, so it has no group View',
    )
  })

  it('enables the switch for a group type with a group copy, and marks delete as blocked', async () => {
    const { api } = await setup({
      path: '/db/grp',
      info: projectInfo,
      types: [groupType],
      projects: [record('p1')],
      groupTypes: ['grp'],
    })
    const rows = api.itemsFor(groupType)
    expect(itemOf(rows, 'switchView').disabledReason).toBeUndefined()
    expect(itemOf(rows, 'delete').disabledReason).toBe(
      '群組類型不能在專案中刪除，請到群組視窗 Group types cannot be deleted from a project',
    )
  })

  it('disables the switch when the project has no group', async () => {
    const standalone: SessionInfo = { ...projectInfo, groupStatus: null, groupId: null, groupFolder: null }
    const { api } = await setup({ path: '/db/grp', info: standalone, types: [groupType] })
    expect(itemOf(api.itemsFor(groupType), 'switchView').disabledReason).toBeTruthy()
  })

  it('labels the switch to project View from a group window when a member project exists', async () => {
    const { api } = await setup({ path: '/group/db/own', info: groupInfo, types: [own], projects: [record('p1')] })
    const rows = api.itemsFor(own)
    expect(itemOf(rows, 'switchView').label).toBe('切換到專案 View Switch to project View')
    expect(itemOf(rows, 'switchView').disabledReason).toBeUndefined()
    expect(shape(rows)).toEqual(SHARED)
  })

  it('disables the switch from a group window with no member project', async () => {
    const { api } = await setup({ path: '/group/db/own', info: groupInfo, types: [own], projects: [] })
    expect(itemOf(api.itemsFor(own), 'switchView').disabledReason).toBeTruthy()
  })

  it('keeps delete last', async () => {
    const { api } = await setup({ path: '/group/db/own', info: groupInfo, types: [own], projects: [record('p1')] })
    expect(api.itemsFor(own).at(-1)).toMatchObject({ id: 'delete', danger: true })
  })

  it('gives a type with entries a delete reason that gives the count', async () => {
    const { api } = await setup({ path: '/db/own', info: projectInfo, types: [own], counts: { own: 3 } })
    expect(itemOf(api.itemsFor(own), 'delete').disabledReason).toContain('3')
  })
})

describe('useTypeMenu run', () => {
  it('creates an entry of the type and opens it', async () => {
    const { api } = await setup({ path: '/db/own', info: projectInfo, types: [own] })
    vi.mocked(createEntry).mockResolvedValue({ id: 'e9' } as never)
    await itemOf(api.itemsFor(own), 'newEntry').run()
    expect(createEntry).toHaveBeenCalledWith('own', '新條目')
    expect(router.currentRoute.value.path).toBe('/db/own/e9')
  })

  it('opens the slots designer of the type in a group window', async () => {
    const { api } = await setup({ path: '/group/db/own', info: groupInfo, types: [own] })
    await itemOf(api.itemsFor(own), 'slots').run()
    expect(router.currentRoute.value.path).toBe('/group/db/own/slots')
  })

  it('does not run a disabled item', async () => {
    const { api, confirm } = await setup({ path: '/db/own', info: projectInfo, types: [own], counts: { own: 3 } })
    await itemOf(api.itemsFor(own), 'delete').run()
    expect(confirm.request).toBeNull()
    expect(deleteType).not.toHaveBeenCalled()
  })

  it('disables delete for a system type, says why, and refuses its Delete button path', async () => {
    const system = { ...own, entryType: { ...own.entryType, systemKey: 'event', undeletable: true } }
    const { api, confirm, toast } = await setup({ path: '/db/own', info: projectInfo, types: [system] })
    expect(itemOf(api.itemsFor(system), 'delete').disabledReason).toBe('系統類型不可刪除 System types cannot be deleted')
    await api.removeType(system)
    expect(confirm.request).toBeNull()
    expect(deleteType).not.toHaveBeenCalled()
    expect(toast.current?.kind).toBe('error')
  })

  it('refuses the Delete button path for a type that still has entries, and says how many', async () => {
    const { api, confirm, toast } = await setup({ path: '/db/own', info: projectInfo, types: [own], counts: { own: 3 } })
    await api.removeType(own)
    expect(confirm.request).toBeNull()
    expect(deleteType).not.toHaveBeenCalled()
    expect(toast.current?.text).toContain('3')
    expect(toast.current?.kind).toBe('error')
  })

  it('does nothing when the user cancels the confirm', async () => {
    const { api, confirm } = await setup({ path: '/db/own', info: projectInfo, types: [own] })
    const pending = api.removeType(own)
    await flushPromises()
    expect(confirm.request?.danger).toBe(true)
    expect(confirm.request?.text).toContain('類型 own')
    confirm.answer(false)
    await pending
    expect(deleteType).not.toHaveBeenCalled()
  })

  it('deletes an empty type after the confirm and reloads the list', async () => {
    const { api, confirm, toast } = await setup({ path: '/db/own', info: projectInfo, types: [own] })
    vi.mocked(deleteType).mockResolvedValue(undefined)
    const pending = api.removeType(own)
    await flushPromises()
    confirm.answer(true)
    await pending
    expect(deleteType).toHaveBeenCalledWith('own')
    expect(listTypes).toHaveBeenCalled()
    expect(toast.current?.kind).toBe('success')
  })

  it('moves to the first remaining type before deleting the open one', async () => {
    const other = typeOf('other', 'own')
    const { api, confirm } = await setup({ path: '/db/own', info: projectInfo, types: [own, other] })
    vi.mocked(listTypes).mockResolvedValue([other])
    vi.mocked(deleteType).mockResolvedValue(undefined)
    const pending = api.removeType(own)
    await flushPromises()
    confirm.answer(true)
    await pending
    expect(router.currentRoute.value.path).toBe('/db/other')
    expect(deleteType).toHaveBeenCalledWith('own')
  })

  it('goes to the empty state when the open type was the last one', async () => {
    const { api, confirm } = await setup({ path: '/db/own', info: projectInfo, types: [own] })
    vi.mocked(deleteType).mockResolvedValue(undefined)
    const pending = api.removeType(own)
    await flushPromises()
    confirm.answer(true)
    await pending
    expect(router.currentRoute.value.path).toBe('/db')
  })

  it('does not delete when the guard blocks the move away from the type', async () => {
    const { api, confirm } = await setup({ path: '/db/own', info: projectInfo, types: [own] })
    const guard = router.beforeEach(() => false)
    const pending = api.removeType(own)
    await flushPromises()
    confirm.answer(true)
    await pending
    guard()
    expect(deleteType).not.toHaveBeenCalled()
  })

  it('does not ask or delete a group type seen from a project', async () => {
    const { api, confirm } = await setup({ path: '/db/grp', info: projectInfo, types: [groupType], groupTypes: ['grp'] })
    await itemOf(api.itemsFor(groupType), 'delete').run()
    expect(confirm.request).toBeNull()
    expect(deleteType).not.toHaveBeenCalled()
  })
})
