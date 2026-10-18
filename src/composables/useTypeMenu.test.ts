import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { defineComponent, h } from 'vue'
import { listRegistryProjects, type ProjectRecord } from '@/api/registry'
import type { SessionInfo } from '@/api/session'
import { getTypeCounts } from '@/api/summary'
import { createEntry, deleteType, listTypes, type EffectiveType } from '@/api/world'
import { useConfirmStore } from '@/stores/confirm'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import { useTypeMenu, type TypeMenuRow, type TypeMenuItem } from './useTypeMenu'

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
  return { entryType: { id, name: `類型 ${id}`, color: 'entity-character', shape: 'circle', sort: 0 }, source }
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
function shape(rows: TypeMenuRow[]): string[] {
  return rows.map((row) => ('separator' in row ? '|' : row.id))
}

function itemIds(rows: TypeMenuRow[]): string[] {
  return rows.filter((row): row is TypeMenuItem => !('separator' in row)).map((row) => row.id)
}

const own = typeOf('own', 'own')
const groupType = typeOf('grp', 'group')

beforeEach(() => {
  vi.resetAllMocks()
})

describe('useTypeMenu items', () => {
  it('lists new entry, slots and delete for an own type, with dividers between non-empty groups only', async () => {
    const { api } = await setup({ path: '/db/own', info: projectInfo, types: [own] })
    expect(shape(api.itemsFor(own))).toEqual(['newEntry', '|', 'slots', '|', 'delete'])
  })

  it('hides delete for a group type seen from a project and keeps the switch when the group copy exists', async () => {
    const { api } = await setup({
      path: '/db/grp',
      info: projectInfo,
      types: [groupType],
      projects: [record('p1')],
      groupTypes: ['grp'],
    })
    expect(shape(api.itemsFor(groupType))).toEqual(['newEntry', '|', 'slots', 'switchVersion'])
  })

  it('hides the switch for an own project type, which has no group copy', async () => {
    const { api } = await setup({ path: '/db/own', info: projectInfo, types: [own], projects: [record('p1')] })
    expect(itemIds(api.itemsFor(own))).not.toContain('switchVersion')
  })

  it('hides the switch when the project has no group', async () => {
    const standalone: SessionInfo = { ...projectInfo, groupStatus: null, groupId: null, groupFolder: null }
    const { api } = await setup({ path: '/db/grp', info: standalone, types: [groupType] })
    expect(itemIds(api.itemsFor(groupType))).not.toContain('switchVersion')
  })

  it('offers the project version from a group window when a member project exists', async () => {
    const { api } = await setup({ path: '/group/db/own', info: groupInfo, types: [own], projects: [record('p1')] })
    expect(api.itemsFor(own).filter((r) => !('separator' in r)).map((r) => (r as TypeMenuItem).label)).toContain(
      '切換到專案版 Go to project version',
    )
    expect(shape(api.itemsFor(own))).toEqual(['newEntry', '|', 'slots', 'switchVersion', '|', 'delete'])
  })

  it('hides the switch from a group window with no member project', async () => {
    const { api } = await setup({ path: '/group/db/own', info: groupInfo, types: [own], projects: [] })
    expect(itemIds(api.itemsFor(own))).not.toContain('switchVersion')
  })

  it('puts the destructive item last', async () => {
    const { api } = await setup({ path: '/group/db/own', info: groupInfo, types: [own], projects: [record('p1')] })
    expect(itemIds(api.itemsFor(own)).at(-1)).toBe('delete')
  })
})

describe('useTypeMenu run', () => {
  it('creates an entry of the type and opens it', async () => {
    const { api } = await setup({ path: '/db/own', info: projectInfo, types: [own] })
    vi.mocked(createEntry).mockResolvedValue({ id: 'e9' } as never)
    await api.run('newEntry', own)
    expect(createEntry).toHaveBeenCalledWith('own', '新條目')
    expect(router.currentRoute.value.path).toBe('/db/own/e9')
  })

  it('opens the slots designer of the type in a group window', async () => {
    const { api } = await setup({ path: '/group/db/own', info: groupInfo, types: [own] })
    await api.run('slots', own)
    expect(router.currentRoute.value.path).toBe('/group/db/own/slots')
  })

  it('refuses to delete a type that still has entries and says how many', async () => {
    const { api, confirm, toast } = await setup({ path: '/db/own', info: projectInfo, types: [own], counts: { own: 3 } })
    await api.run('delete', own)
    expect(confirm.request).toBeNull()
    expect(deleteType).not.toHaveBeenCalled()
    expect(toast.current?.text).toContain('3')
    expect(toast.current?.kind).toBe('error')
  })

  it('does nothing when the user cancels the confirm', async () => {
    const { api, confirm } = await setup({ path: '/db/own', info: projectInfo, types: [own] })
    const pending = api.run('delete', own)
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
    const pending = api.run('delete', own)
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
    const pending = api.run('delete', own)
    await flushPromises()
    confirm.answer(true)
    await pending
    expect(router.currentRoute.value.path).toBe('/db/other')
    expect(deleteType).toHaveBeenCalledWith('own')
  })

  it('goes to the empty state when the open type was the last one', async () => {
    const { api, confirm } = await setup({ path: '/db/own', info: projectInfo, types: [own] })
    vi.mocked(deleteType).mockResolvedValue(undefined)
    const pending = api.run('delete', own)
    await flushPromises()
    confirm.answer(true)
    await pending
    expect(router.currentRoute.value.path).toBe('/db')
  })

  it('does not delete when the guard blocks the move away from the type', async () => {
    const { api, confirm } = await setup({ path: '/db/own', info: projectInfo, types: [own] })
    const guard = router.beforeEach(() => false)
    const pending = api.run('delete', own)
    await flushPromises()
    confirm.answer(true)
    await pending
    guard()
    expect(deleteType).not.toHaveBeenCalled()
  })

  it('ignores delete for a group type seen from a project', async () => {
    const { api, confirm } = await setup({ path: '/db/grp', info: projectInfo, types: [groupType], groupTypes: ['grp'] })
    await api.run('delete', groupType)
    expect(confirm.request).toBeNull()
    expect(deleteType).not.toHaveBeenCalled()
  })
})
