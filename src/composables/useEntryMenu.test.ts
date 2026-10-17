import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { defineComponent, h } from 'vue'
import { listRegistryProjects, type ProjectRecord } from '@/api/registry'
import type { SessionInfo } from '@/api/session'
import type { EntrySummary } from '@/api/summary'
import { getTypeCounts } from '@/api/summary'
import { listTypes, type EffectiveType } from '@/api/world'
import { useConfirmStore } from '@/stores/confirm'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import { useEntryMenu, type EntryMenuEntry } from './useEntryMenu'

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

const summaries = [
  { id: 'e-own', typeId: 'char', handle: 'own', name: '林默', source: 'own' },
  { id: 'e-group', typeId: 'char', handle: 'grp', name: '沈舟', source: 'group' },
  { id: 'e-over', typeId: 'char', handle: 'ovr', name: '蘇禾', source: 'overridden' },
] as EntrySummary[]

const own: EntryMenuEntry = summaries[0]
const group: EntryMenuEntry = summaries[1]
const overridden: EntryMenuEntry = summaries[2]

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

function typeOf(id: string, source: EffectiveType['source']): EffectiveType {
  return { entryType: { id, name: id, color: 'entity-character', shape: 'circle', sort: 0 }, source }
}

const stub = { render: () => null }
let router: Router

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/db/:typeId', component: stub },
      { path: '/db/:typeId/:entryId', component: stub },
      { path: '/group/db/:typeId', component: stub },
      { path: '/group/db/:typeId/:entryId', component: stub },
    ],
  })
}

async function setup(path: string, info: SessionInfo) {
  setActivePinia(createPinia())
  router = makeRouter()
  const session = useSessionStore()
  const db = useDbStore()
  session.info = info
  db.summaries = summaries
  vi.spyOn(db, 'isGroupType').mockImplementation((id) => id === 'char')
  await router.push(path)
  let api!: ReturnType<typeof useEntryMenu>
  const Host = defineComponent({
    setup: () => {
      api = useEntryMenu()
      return () => h('div')
    },
  })
  mount(Host, { global: { plugins: [router] } })
  await flushPromises()
  return { api, session, db, confirm: useConfirmStore(), toast: useToastStore() }
}

function ids(entry: EntryMenuEntry, api: ReturnType<typeof useEntryMenu>): string[] {
  return api.itemsFor(entry).map((item) => item.id)
}

beforeEach(() => {
  vi.mocked(listRegistryProjects).mockReset().mockResolvedValue([])
  vi.mocked(listTypes).mockResolvedValue([typeOf('char', 'group')])
  vi.mocked(getTypeCounts).mockResolvedValue([])
})

describe('useEntryMenu visibility in a project', () => {
  it('offers copy and delete for an own entry without a group copy', async () => {
    const { api } = await setup('/db/char', projectInfo)
    expect(ids(own, api)).toEqual(['copyHandle', 'delete'])
  })

  it('offers copy and go-to-group for a group entry, without delete', async () => {
    const { api } = await setup('/db/char', projectInfo)
    expect(ids(group, api)).toEqual(['copyHandle', 'switchVersion'])
    expect(api.itemsFor(group).find((i) => i.id === 'switchVersion')?.label).toBe('切換到群組版 Go to group version')
  })

  it('offers go-to-group for an overridden entry', async () => {
    const { api } = await setup('/db/char', projectInfo)
    expect(ids(overridden, api)).toEqual(['copyHandle', 'switchVersion'])
  })

  it('hides go-to-group when the group is unavailable', async () => {
    const { api } = await setup('/db/char', { ...projectInfo, groupFolder: null })
    expect(ids(group, api)).toEqual(['copyHandle'])
  })
})

describe('useEntryMenu visibility in a group', () => {
  it('offers delete for an own group entry and go-to-project when a project exists', async () => {
    vi.mocked(listRegistryProjects).mockResolvedValue([record('a')])
    const { api } = await setup('/group/db/char', groupInfo)
    await flushPromises()
    expect(ids(own, api)).toEqual(['copyHandle', 'delete', 'switchVersion'])
    expect(api.itemsFor(own).find((i) => i.id === 'switchVersion')?.label).toBe('切換到專案版 Go to project version')
  })

  it('hides go-to-project when no project is attached', async () => {
    const { api } = await setup('/group/db/char', groupInfo)
    expect(ids(own, api)).toEqual(['copyHandle', 'delete'])
  })
})

describe('useEntryMenu copy handle', () => {
  it('copies the @handle and confirms in the status bar', async () => {
    const { api, toast } = await setup('/db/char', projectInfo)
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await api.run('copyHandle', own)
    expect(writeText).toHaveBeenCalledWith('@own')
    expect(toast.current?.kind).toBe('success')
    expect(toast.current?.text).toContain('@own')
  })

  it('falls back to the name when the handle is empty', async () => {
    const { api } = await setup('/db/char', projectInfo)
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await api.run('copyHandle', { ...own, handle: '' })
    expect(writeText).toHaveBeenCalledWith('@林默')
  })

  it('reports a clipboard failure through the toast', async () => {
    const { api, toast } = await setup('/db/char', projectInfo)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockRejectedValue(new DOMException('denied')) },
      configurable: true,
    })
    await api.run('copyHandle', own)
    expect(toast.current?.kind).toBe('error')
    expect(toast.current?.text).toContain('複製代號失敗，請再試一次。')
  })
})

describe('useEntryMenu delete', () => {
  it('deletes an own entry after confirmation', async () => {
    const { api, db, confirm, toast } = await setup('/db/char', projectInfo)
    const ask = vi.spyOn(confirm, 'ask').mockResolvedValue(true)
    const remove = vi.spyOn(db, 'removeEntry').mockResolvedValue(true)
    await api.run('delete', own)
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ danger: true }))
    expect(remove).toHaveBeenCalledWith('e-own')
    expect(toast.current?.kind).toBe('success')
    expect(router.currentRoute.value.path).toBe('/db/char')
  })

  it('keeps the entry when the confirmation is declined', async () => {
    const { api, db, confirm } = await setup('/db/char', projectInfo)
    vi.spyOn(confirm, 'ask').mockResolvedValue(false)
    const remove = vi.spyOn(db, 'removeEntry').mockResolvedValue(true)
    await api.run('delete', own)
    expect(remove).not.toHaveBeenCalled()
  })

  it('leaves the open entry page before deleting it', async () => {
    const { api, db, confirm } = await setup('/db/char/e-own', projectInfo)
    vi.spyOn(confirm, 'ask').mockResolvedValue(true)
    const remove = vi.spyOn(db, 'removeEntry').mockResolvedValue(true)
    await api.run('delete', own)
    expect(router.currentRoute.value.path).toBe('/db/char')
    expect(remove).toHaveBeenCalledWith('e-own')
  })

  it('does not delete when the page change is blocked by the unsaved-changes guard', async () => {
    const { api, db, confirm } = await setup('/db/char/e-own', projectInfo)
    vi.spyOn(confirm, 'ask').mockResolvedValue(true)
    const remove = vi.spyOn(db, 'removeEntry').mockResolvedValue(true)
    const unguard = router.beforeEach((to) => (to.path === '/db/char' ? false : true))
    await api.run('delete', own)
    unguard()
    expect(router.currentRoute.value.path).toBe('/db/char/e-own')
    expect(remove).not.toHaveBeenCalled()
  })

  it('does not offer or run delete for a group entry', async () => {
    const { api, db, confirm } = await setup('/db/char', projectInfo)
    const ask = vi.spyOn(confirm, 'ask').mockResolvedValue(true)
    const remove = vi.spyOn(db, 'removeEntry').mockResolvedValue(true)
    expect(ids(group, api)).not.toContain('delete')
    await api.run('delete', group)
    expect(ask).not.toHaveBeenCalled()
    expect(remove).not.toHaveBeenCalled()
  })
})

describe('useEntryMenu switch version', () => {
  it('opens the group at the entry page', async () => {
    const { api, session } = await setup('/db/char', projectInfo)
    const open = vi.spyOn(session, 'openGroup').mockResolvedValue(true)
    await api.run('switchVersion', group)
    await flushPromises()
    expect(open).toHaveBeenCalledWith('/g/world')
    expect(router.currentRoute.value.path).toBe('/group/db/char/e-group')
  })

  it('does nothing for an own entry in a project', async () => {
    const { api, session } = await setup('/db/char', projectInfo)
    const open = vi.spyOn(session, 'openGroup').mockResolvedValue(true)
    await api.run('switchVersion', own)
    expect(open).not.toHaveBeenCalled()
  })
})
