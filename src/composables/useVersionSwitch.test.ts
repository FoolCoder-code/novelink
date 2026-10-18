import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, watch } from 'vue'
import { listRegistryProjects, type ProjectRecord } from '@/api/registry'
import type { SessionInfo } from '@/api/session'
import { getTypeCounts } from '@/api/summary'
import { listTypes, type EffectiveType } from '@/api/world'
import { useDbStore } from '@/stores/db'
import { openGroupSession } from '@/api/session'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import { logInfo } from '@/log'
import { entryTargetPath, targetPath, useVersionSwitch, type TargetContext } from './useVersionSwitch'

vi.mock('@/api/registry')
vi.mock('@/api/session')
vi.mock('@/api/summary')
vi.mock('@/api/world')
vi.mock('@/log', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const summaries: TargetContext['summaries'] = [
  { id: 'e-group', typeId: 'char', source: 'group' },
  { id: 'e-over', typeId: 'char', source: 'overridden' },
  { id: 'e-own', typeId: 'char', source: 'own' },
  { id: 'e-place', typeId: 'place', source: 'group' },
]

function typeOf(id: string, source: EffectiveType['source']): EffectiveType {
  return { entryType: { id, name: id, color: 'entity-character', shape: 'circle', sort: 0, systemKey: null, undeletable: false }, source }
}

const groupTypes = new Set(['char', 'place'])

function toGroup(extra: Partial<TargetContext> = {}): TargetContext {
  return {
    mode: 'toGroup',
    summaries,
    isGroupType: (id) => groupTypes.has(id),
    ...extra,
  }
}

const toProject: TargetContext = {
  mode: 'toProject',
  summaries: [],
  isGroupType: () => false,
}

describe('targetPath from a project path to the group', () => {
  it('maps an entry that the group has to the group entry', () => {
    expect(targetPath('/db/char/e-group', toGroup())).toBe('/group/db/char/e-group')
  })

  it('maps an overridden entry to the group entry', () => {
    expect(targetPath('/db/char/e-over', toGroup())).toBe('/group/db/char/e-over')
  })

  it('maps an own entry to the whole group DB', () => {
    expect(targetPath('/db/char/e-own', toGroup())).toBe('/group/db')
  })

  it('maps an unknown entry to the whole group DB', () => {
    expect(targetPath('/db/char/missing', toGroup())).toBe('/group/db')
  })

  it('keeps the relations and appearances tabs for a group entry', () => {
    expect(targetPath('/db/char/e-group/relations', toGroup())).toBe('/group/db/char/e-group/relations')
    expect(targetPath('/db/char/e-over/appearances', toGroup())).toBe('/group/db/char/e-over/appearances')
  })

  it('falls back to the whole DB for an own entry tab', () => {
    expect(targetPath('/db/char/e-own/relations', toGroup())).toBe('/group/db')
  })

  it('falls back to the whole DB for an unknown tab or extra segments', () => {
    expect(targetPath('/db/char/e-group/other', toGroup())).toBe('/group/db')
    expect(targetPath('/db/char/e-group/relations/x', toGroup())).toBe('/group/db')
  })

  it('treats an entry as not in the group when its summary is for another type', () => {
    expect(targetPath('/db/place/e-place', toGroup())).toBe('/group/db/place/e-place')
    expect(targetPath('/db/place/e-group', toGroup())).toBe('/group/db')
  })

  it('treats every entry as not in the group when the summaries are not loaded', () => {
    expect(targetPath('/db/char/e-group', toGroup({ summaries: [] }))).toBe('/group/db')
  })

  it('maps a group type to the group type page', () => {
    expect(targetPath('/db/char', toGroup())).toBe('/group/db/char')
  })

  it('maps an own type to the whole group DB', () => {
    expect(targetPath('/db/own-type', toGroup())).toBe('/group/db')
  })

  it('maps the slots page of a group type and of an own type', () => {
    expect(targetPath('/db/char/slots', toGroup())).toBe('/group/db/char/slots')
    expect(targetPath('/db/own-type/slots', toGroup())).toBe('/group/db')
  })

  it('maps the DB root to the group DB', () => {
    expect(targetPath('/db', toGroup())).toBe('/group/db')
    expect(targetPath('/db/', toGroup())).toBe('/group/db')
  })

  it('maps the timeline to the group timeline', () => {
    expect(targetPath('/timeline', toGroup())).toBe('/group/timeline')
  })

  it('maps the project graph to the group graph', () => {
    expect(targetPath('/graph', toGroup())).toBe('/group/graph')
  })

  it('falls back to the group DB for unknown paths', () => {
    expect(targetPath('/dbx/char', toGroup())).toBe('/group/db')
    expect(targetPath('/projects', toGroup())).toBe('/group/db')
  })
})

describe('targetPath from a group path to the project', () => {
  it('removes the group prefix for entry tabs', () => {
    expect(targetPath('/group/db/char/e-group/relations', toProject)).toBe('/db/char/e-group/relations')
  })

  it('removes the group prefix for types and slots', () => {
    expect(targetPath('/group/db/char', toProject)).toBe('/db/char')
    expect(targetPath('/group/db/char/slots', toProject)).toBe('/db/char/slots')
  })

  it('maps the group timeline to the project timeline', () => {
    expect(targetPath('/group/timeline', toProject)).toBe('/timeline')
  })

  it('maps the group DB root to the project DB', () => {
    expect(targetPath('/group/db', toProject)).toBe('/db')
  })

  it('maps the group graph to the project graph', () => {
    expect(targetPath('/group/graph', toProject)).toBe('/graph')
  })

  it('falls back to the project DB for other paths', () => {
    expect(targetPath('/group/overview', toProject)).toBe('/db')
    expect(targetPath('/group/settings', toProject)).toBe('/db')
  })
})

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

function record(id: string, over: Partial<ProjectRecord> = {}): ProjectRecord {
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
    ...over,
  }
}

const router: Router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/:p(.*)*', component: { render: () => null } }],
})

async function setup(path: string, info: SessionInfo | null) {
  setActivePinia(createPinia())
  const session = useSessionStore()
  const db = useDbStore()
  session.info = info
  db.summaries = [
    { id: 'e-group', typeId: 'char', source: 'group' },
    { id: 'e-own', typeId: 'char', source: 'own' },
  ] as typeof db.summaries
  vi.spyOn(db, 'isGroupType').mockImplementation((id) => id === 'char')
  await router.push(path)
  const Host = defineComponent({
    setup: () => ({ v: useVersionSwitch() }),
    render: () => h('div'),
  })
  const wrapper = mount(Host, { global: { plugins: [router] } })
  const v = (wrapper.vm as unknown as { v: ReturnType<typeof useVersionSwitch> }).v
  return { v, session, db, toast: useToastStore() }
}

describe('useVersionSwitch states', () => {
  beforeEach(() => {
    vi.mocked(listRegistryProjects).mockReset()
  })

  it('has no mode without a session', async () => {
    const { v } = await setup('/db', null)
    expect(v.mode.value).toBeNull()
    expect(v.canSwitch.value).toBe(false)
    expect(v.reason.value).toBeNull()
  })

  it('has no mode for a project without a group', async () => {
    const { v } = await setup('/db', { ...projectInfo, groupStatus: 'none', groupId: null, groupFolder: null })
    expect(v.mode.value).toBeNull()
    expect(v.canSwitch.value).toBe(false)
  })

  it('is ready to switch to the group when the group is attached', async () => {
    const { v } = await setup('/db', projectInfo)
    expect(v.mode.value).toBe('toGroup')
    expect(v.canSwitch.value).toBe(true)
    expect(v.reason.value).toBeNull()
  })

  it.each(['unavailable', 'idMismatch'] as const)('disables the switch when the group is %s', async (status) => {
    const { v } = await setup('/db', { ...projectInfo, groupStatus: status })
    expect(v.canSwitch.value).toBe(false)
    expect(v.reason.value).toBe('群組目前無法使用 The group is unavailable')
  })

  it('disables the switch when the group folder is unknown', async () => {
    const { v } = await setup('/db', { ...projectInfo, groupFolder: null })
    expect(v.canSwitch.value).toBe(false)
    expect(v.reason.value).toBe('找不到群組資料夾 Group folder not found')
  })

  it('disables a group window with zero candidates', async () => {
    vi.mocked(listRegistryProjects).mockResolvedValue([record('a', { groupId: 'other' })])
    const { v } = await setup('/group/db', groupInfo)
    expect(v.mode.value).toBe('toProject')
    await v.loadCandidates()
    expect(v.candidates.value).toEqual([])
    expect(v.canSwitch.value).toBe(false)
    expect(v.reason.value).toBe('沒有成員專案 No member project')
  })

  it('enables a group window with one candidate', async () => {
    vi.mocked(listRegistryProjects).mockResolvedValue([record('a')])
    const { v } = await setup('/group/db', groupInfo)
    await v.loadCandidates()
    expect(v.candidates.value.map((p) => p.id)).toEqual(['a'])
    expect(v.canSwitch.value).toBe(true)
  })

  it('lists many candidates sorted by lastOpened, skipping archived, missing and foreign ones', async () => {
    vi.mocked(listRegistryProjects).mockResolvedValue([
      record('old', { lastOpened: 1 }),
      record('new', { lastOpened: 9 }),
      record('mid', { lastOpened: 5 }),
      record('archived', { lastOpened: 10, archived: true }),
      record('gone', { lastOpened: 11, missing: true }),
      record('foreign', { lastOpened: 12, groupId: 'g2' }),
      record('solo', { lastOpened: 0, groupId: null }),
    ])
    const { v } = await setup('/group/db', groupInfo)
    await v.loadCandidates()
    expect(v.candidates.value.map((p) => p.id)).toEqual(['new', 'mid', 'old'])
  })

  it('loads no candidates outside a group window', async () => {
    const { v } = await setup('/db', projectInfo)
    await v.loadCandidates()
    expect(v.candidates.value).toEqual([])
    expect(listRegistryProjects).not.toHaveBeenCalled()
  })

  it('toasts when the candidates cannot be loaded', async () => {
    vi.mocked(listRegistryProjects).mockRejectedValue(new Error('boom'))
    const { v, toast } = await setup('/group/db', groupInfo)
    const spy = vi.spyOn(toast, 'pushError')
    await v.loadCandidates()
    expect(spy).toHaveBeenCalled()
    expect(v.candidates.value).toEqual([])
  })
})

describe('useVersionSwitch switching', () => {
  beforeEach(() => {
    vi.mocked(listRegistryProjects).mockReset()
    vi.mocked(listTypes).mockResolvedValue([typeOf('char', 'group'), typeOf('own', 'own')])
    vi.mocked(getTypeCounts).mockResolvedValue([])
  })

  it('opens the group and navigates to the mapped path when the open succeeds', async () => {
    const { v, session } = await setup('/db/char/e-group/relations', projectInfo)
    const open = vi.spyOn(session, 'openGroup').mockResolvedValue(true)
    await v.switchTo()
    await flushPromises()
    expect(open).toHaveBeenCalledWith('/g/world')
    expect(router.currentRoute.value.path).toBe('/group/db/char/e-group/relations')
  })

  it('keeps the route when the user cancels the unsaved-changes prompt', async () => {
    const { v, session } = await setup('/db/char/e-group', projectInfo)
    vi.spyOn(session, 'openGroup').mockResolvedValue(false)
    const push = vi.spyOn(router, 'push')
    await v.switchTo()
    expect(push).not.toHaveBeenCalled()
    expect(router.currentRoute.value.path).toBe('/db/char/e-group')
    push.mockRestore()
  })

  it('computes the target before the session changes', async () => {
    const { v, session, db } = await setup('/db/char/e-group', projectInfo)
    vi.spyOn(session, 'openGroup').mockImplementation(async () => {
      db.summaries = []
      session.info = groupInfo
      return true
    })
    await v.switchTo()
    expect(router.currentRoute.value.path).toBe('/group/db/char/e-group')
  })

  it('uses the whole group DB for an own entry', async () => {
    const { v, session } = await setup('/db/char/e-own', projectInfo)
    vi.spyOn(session, 'openGroup').mockResolvedValue(true)
    await v.switchTo()
    expect(router.currentRoute.value.path).toBe('/group/db')
  })

  it('opens the chosen project from a group window and maps the path', async () => {
    vi.mocked(listRegistryProjects).mockResolvedValue([record('a', { lastOpened: 1 }), record('b', { lastOpened: 2 })])
    const { v, session } = await setup('/group/db/char/e-group/appearances', groupInfo)
    await v.loadCandidates()
    const open = vi.spyOn(session, 'openProject').mockResolvedValue(true)
    await v.switchTo('/p/a')
    expect(open).toHaveBeenCalledWith('/p/a')
    expect(router.currentRoute.value.path).toBe('/db/char/e-group/appearances')
  })

  it('opens the only candidate when no folder is given', async () => {
    vi.mocked(listRegistryProjects).mockResolvedValue([record('only')])
    const { v, session } = await setup('/group/timeline', groupInfo)
    await v.loadCandidates()
    const open = vi.spyOn(session, 'openProject').mockResolvedValue(true)
    await v.switchTo()
    expect(open).toHaveBeenCalledWith('/p/only')
    expect(router.currentRoute.value.path).toBe('/timeline')
  })

  it('toasts and keeps the route when the open fails', async () => {
    const { v, session, toast } = await setup('/db/char', projectInfo)
    const spy = vi.spyOn(toast, 'pushError')
    vi.spyOn(session, 'openGroup').mockRejectedValue(new Error('no'))
    await v.switchTo()
    expect(spy).toHaveBeenCalled()
    expect(router.currentRoute.value.path).toBe('/db/char')
  })
})

describe('useVersionSwitch reloads the DB for the new scope', () => {
  const projectTypes = [typeOf('char', 'group'), typeOf('own', 'own')]
  const groupTypes = [typeOf('char', 'own'), typeOf('place', 'own')]

  // Mirrors App.vue: a session change resets the DB store.
  async function setupDb(path: string, groupList: EffectiveType[] = groupTypes) {
    setActivePinia(createPinia())
    const session = useSessionStore()
    const db = useDbStore()
    session.info = projectInfo
    vi.mocked(listTypes).mockImplementation(async () => (session.info?.kind === 'group' ? groupList : projectTypes))
    vi.mocked(getTypeCounts).mockImplementation(async () =>
      session.info?.kind === 'group'
        ? [{ typeId: 'char', count: 3, inherited: 0 }, { typeId: 'place', count: 5, inherited: 0 }]
        : [{ typeId: 'char', count: 1, inherited: 1 }, { typeId: 'own', count: 2, inherited: 0 }],
    )
    watch(() => session.info?.id, () => db.reset())
    await db.loadTypes()
    await db.loadCounts()
    vi.mocked(openGroupSession).mockResolvedValue(groupInfo)
    await router.push(path)
    const Host = defineComponent({ setup: () => ({ v: useVersionSwitch() }), render: () => h('div') })
    const wrapper = mount(Host, { global: { plugins: [router] } })
    const v = (wrapper.vm as unknown as { v: ReturnType<typeof useVersionSwitch> }).v
    return { v, db }
  }

  it('reloads the type list and counts after switching to the group', async () => {
    const { v, db } = await setupDb('/db/char')
    await v.switchTo()
    await flushPromises()
    expect(db.types.map((t) => t.entryType.id)).toEqual(['char', 'place'])
    expect(db.counts).toEqual({ char: 3, place: 5 })
    expect(db.inheritedCounts).toEqual({ char: 0, place: 0 })
    expect(router.currentRoute.value.path).toBe('/group/db/char')
  })

  it('routes only after the type list has loaded', async () => {
    const { v } = await setupDb('/db/char')
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const loadTypes = vi.mocked(listTypes).getMockImplementation()!
    vi.mocked(listTypes).mockImplementation(async (...args) => {
      await gate
      return loadTypes(...args)
    })
    const push = vi.spyOn(router, 'push')
    const switching = v.switchTo()
    await flushPromises()
    expect(push).not.toHaveBeenCalled()
    release()
    await switching
    await flushPromises()
    expect(push).toHaveBeenCalledTimes(1)
    push.mockRestore()
  })

  it('logs one phase timing line per switch that names no path', async () => {
    const { v } = await setupDb('/db/char')
    vi.mocked(logInfo).mockClear()
    await v.switchTo()
    await flushPromises()
    expect(logInfo).toHaveBeenCalledTimes(1)
    expect(vi.mocked(logInfo).mock.calls[0][0]).toMatch(/^version_switch mode=toGroup open_ms=\d+ reload_ms=\d+ route_ms=\d+$/)
  })

  it('falls back to the whole group DB when the selected type is missing in the group', async () => {
    const { v, db } = await setupDb('/db/char', [typeOf('place', 'own')])
    await v.switchTo()
    await flushPromises()
    expect(db.types.map((t) => t.entryType.id)).toEqual(['place'])
    expect(router.currentRoute.value.path).toBe('/group/db')
  })
})

describe('entryTargetPath', () => {
  it('maps a group or overridden entry to its group page', () => {
    expect(entryTargetPath('char', 'e-group', toGroup())).toBe('/group/db/char/e-group')
    expect(entryTargetPath('char', 'e-over', toGroup())).toBe('/group/db/char/e-over')
  })

  it('returns null for an own entry or an unknown id', () => {
    expect(entryTargetPath('char', 'e-own', toGroup())).toBeNull()
    expect(entryTargetPath('char', 'missing', toGroup())).toBeNull()
  })

  it('returns null when the type is not a group type', () => {
    expect(entryTargetPath('own', 'e-group', toGroup())).toBeNull()
  })

  it('maps any entry to the project page from a group window', () => {
    expect(entryTargetPath('char', 'e-group', toProject)).toBe('/db/char/e-group')
  })
})

describe('useVersionSwitch switching by entry', () => {
  beforeEach(() => {
    vi.mocked(listRegistryProjects).mockReset()
    vi.mocked(listTypes).mockResolvedValue([typeOf('char', 'group'), typeOf('own', 'own')])
    vi.mocked(getTypeCounts).mockResolvedValue([])
  })

  it('opens the group at the entry page from another page', async () => {
    const { v, session } = await setup('/db/char', projectInfo)
    const open = vi.spyOn(session, 'openGroup').mockResolvedValue(true)
    await v.switchToEntry('char', 'e-group')
    await flushPromises()
    expect(open).toHaveBeenCalledWith('/g/world')
    expect(router.currentRoute.value.path).toBe('/group/db/char/e-group')
  })

  it('reports the counterpart page of an entry for each version', async () => {
    const { v } = await setup('/db/char', projectInfo)
    expect(v.counterpartOf('char', 'e-group')).toBe('/group/db/char/e-group')
    expect(v.counterpartOf('char', 'e-own')).toBeNull()
  })

  it('does nothing for an entry without a group copy', async () => {
    const { v, session } = await setup('/db/char', projectInfo)
    const open = vi.spyOn(session, 'openGroup').mockResolvedValue(true)
    await v.switchToEntry('char', 'e-own')
    expect(open).not.toHaveBeenCalled()
    expect(router.currentRoute.value.path).toBe('/db/char')
  })

  it('opens the given project at the entry page from a group window', async () => {
    vi.mocked(listRegistryProjects).mockResolvedValue([record('a')])
    const { v, session } = await setup('/group/db/char', groupInfo)
    await v.loadCandidates()
    const open = vi.spyOn(session, 'openProject').mockResolvedValue(true)
    await v.switchToEntry('char', 'e-group', '/p/a')
    await flushPromises()
    expect(open).toHaveBeenCalledWith('/p/a')
    expect(router.currentRoute.value.path).toBe('/db/char/e-group')
  })
})
