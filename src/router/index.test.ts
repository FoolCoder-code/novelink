import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { sessionInfo, type SessionInfo } from '@/api/session'
import { listTypes, type EffectiveType } from '@/api/world'
import { useLanguageStore } from '@/stores/language'
import { navigationFor, type NavScope } from '@/shell/navigation'
import GlobalSettingsView from '@/views/GlobalSettingsView.vue'
import CalendarSettingsView from '@/views/settings/CalendarSettingsView.vue'
import GeneralSettingsView from '@/views/settings/GeneralSettingsView.vue'
import GroupGeneralSettingsView from '@/views/settings/GroupGeneralSettingsView.vue'
import GroupMembersSettingsView from '@/views/settings/GroupMembersSettingsView.vue'
import MetadataSettingsView from '@/views/settings/MetadataSettingsView.vue'
import { createAppRouter } from './index'

vi.mock('@/api/session')
vi.mock('@/api/world')

const scopes: NavScope[] = ['project', 'group']

const projectSession: SessionInfo = {
  kind: 'project',
  path: '/p/novel',
  id: 'p1',
  name: '長篇 Novel',
  groupStatus: 'none',
  groupId: null,
  groupFolder: null,
}

const groupSession: SessionInfo = {
  kind: 'group',
  path: '/g/world',
  id: 'g1',
  name: '世界觀 World',
  groupStatus: null,
  groupId: null,
  groupFolder: null,
}

function allItems() {
  return scopes.flatMap((scope) => {
    const { top, bottom } = navigationFor(scope)
    return [...top, ...bottom]
  })
}

function withSession(info: SessionInfo | null) {
  if (info) vi.mocked(sessionInfo).mockResolvedValue(info)
  else vi.mocked(sessionInfo).mockRejectedValue({ code: 'noSession', message: 'none' })
}

const characters: EffectiveType = {
  entryType: { id: 't-char', name: '角色', color: 'entity-character', shape: 'circle', sort: 0, systemKey: null, undeletable: false },
  source: 'own',
}

const factions: EffectiveType = {
  entryType: { id: 't-fac', name: '勢力', color: 'entity-faction', shape: 'hexagon', sort: 1, systemKey: null, undeletable: false },
  source: 'group',
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(listTypes).mockResolvedValue([])
})

describe('app router', () => {
  it('reads route titles in the current language', () => {
    const router = createAppRouter(createMemoryHistory())
    const language = useLanguageStore()
    language.setPrimary('en')
    language.setSecondary('off')
    try {
      expect(router.resolve('/projects').meta.title).toBe('Projects')
    } finally {
      language.setPrimary('zh-Hant')
      language.setSecondary('en')
    }
  })

  it('redirects / to /overview', async () => {
    withSession(projectSession)
    const router = createAppRouter(createMemoryHistory())
    await router.push('/')
    expect(router.currentRoute.value.path).toBe('/overview')
  })

  it('sends an unknown path to the overview, or to the group home in a group window', async () => {
    withSession(projectSession)
    const project = createAppRouter(createMemoryHistory())
    await project.push('/settings')
    expect(project.currentRoute.value.path).toBe('/overview')

    setActivePinia(createPinia())
    withSession(groupSession)
    const group = createAppRouter(createMemoryHistory())
    await group.push('/no/such/page')
    expect(group.currentRoute.value.path).toBe('/group/overview')
  })

  it('resolves every nav target in both scopes', () => {
    const router = createAppRouter(createMemoryHistory())
    for (const item of allItems()) {
      expect(router.resolve(item.to).matched.length, item.to).toBeGreaterThan(0)
    }
  })

  it('registers each top-level path only once', () => {
    const router = createAppRouter(createMemoryHistory())
    const paths = router.options.routes.map((r) => r.path)
    expect(new Set(paths).size).toBe(paths.length)
  })

  it('shows the sidebar on the timeline and graph pages in both windows', () => {
    const router = createAppRouter(createMemoryHistory())
    for (const path of ['/timeline', '/group/timeline', '/graph', '/group/graph']) {
      const route = router.options.routes.find((r) => r.path === path)
      expect(route?.meta?.sidebar, path).toBe(true)
    }
  })

  it('registers the DB layout for both prefixes with children', () => {
    const router = createAppRouter(createMemoryHistory())
    for (const prefix of ['/db', '/group/db']) {
      const parent = router.options.routes.find((r) => r.path === prefix)
      expect(parent?.children?.length, prefix).toBeGreaterThan(0)
      expect(parent?.meta?.sidebar, prefix).toBe(true)
    }
  })

  it('resolves the slots page before an entry with the id slots', () => {
    const router = createAppRouter(createMemoryHistory())
    for (const prefix of ['/db', '/group/db']) {
      const matched = router.resolve(`${prefix}/abc/slots`).matched
      expect(matched.at(-1)?.path).toBe(`${prefix}/:typeId/slots`)
    }
  })

  it('resolves a type, an entry and its relations under each prefix', () => {
    const router = createAppRouter(createMemoryHistory())
    for (const prefix of ['/db', '/group/db']) {
      expect(router.resolve(`${prefix}/abc`).matched.at(-1)?.path).toBe(`${prefix}/:typeId`)
      expect(router.resolve(`${prefix}/abc/e1`).matched.at(-1)?.path).toBe(`${prefix}/:typeId/:entryId`)
      expect(router.resolve(`${prefix}/abc/e1/relations`).matched.at(-1)?.path).toBe(
        `${prefix}/:typeId/:entryId/relations`,
      )
    }
  })

  it('resolves the appearances tab under each prefix', () => {
    const router = createAppRouter(createMemoryHistory())
    for (const prefix of ['/db', '/group/db']) {
      expect(router.resolve(`${prefix}/abc/e1/appearances`).matched.at(-1)?.path).toBe(
        `${prefix}/:typeId/:entryId/appearances`,
      )
    }
    expect(router.resolve('/db/x/e/appearances').matched.at(-1)?.path).toBe(
      '/db/:typeId/:entryId/appearances',
    )
  })

  it('gives nested DB paths the DB title', () => {
    const router = createAppRouter(createMemoryHistory())
    expect(router.resolve('/db/abc/e1').meta.title).toBe('設定庫 DB')
  })

  it('redirects a bare /db to the first type', async () => {
    withSession(projectSession)
    vi.mocked(listTypes).mockResolvedValue([characters, factions])
    const router = createAppRouter(createMemoryHistory())
    await router.push('/db')
    expect(router.currentRoute.value.path).toBe('/db/t-char')
  })

  it('redirects a bare /group/db to the first type in a group session', async () => {
    withSession(groupSession)
    vi.mocked(listTypes).mockResolvedValue([factions])
    const router = createAppRouter(createMemoryHistory())
    await router.push('/group/db')
    expect(router.currentRoute.value.path).toBe('/group/db/t-fac')
  })

  it('stays on the bare prefix when there are no types', async () => {
    withSession(projectSession)
    vi.mocked(listTypes).mockResolvedValue([])
    const router = createAppRouter(createMemoryHistory())
    await router.push('/db')
    expect(router.currentRoute.value.path).toBe('/db')
    expect(router.currentRoute.value.matched.at(-1)?.props.default).toEqual({
      message: '尚無類型。請先新增類型。 No types yet. Add a type first.',
      showNewType: true,
    })
  })

  it('gives every stub route a title taken from its nav label', () => {
    const router = createAppRouter(createMemoryHistory())
    for (const item of allItems()) {
      // These two open their first page.
      if (item.to === '/overview' || ['/settings/project', '/group/settings'].includes(item.to)) continue
      expect(router.resolve(item.to).meta.title, item.to).toBe(item.label)
    }
  })

  it('registers each timeline path once, as the timeline page rather than a stub', () => {
    const router = createAppRouter(createMemoryHistory())
    for (const path of ['/timeline', '/group/timeline']) {
      const records = router.getRoutes().filter((r) => r.path === path)
      expect(records, path).toHaveLength(1)
      expect(router.resolve(path).meta.title, path).toBe(allItems().find((i) => i.to === path)?.label)
    }
  })

  it('sends /overview to /projects when no session is open', async () => {
    withSession(null)
    const router = createAppRouter(createMemoryHistory())
    await router.push('/overview')
    expect(router.currentRoute.value.path).toBe('/projects')
  })

  it('keeps public paths reachable without a session', async () => {
    withSession(null)
    const router = createAppRouter(createMemoryHistory())
    await router.push('/projects')
    expect(router.currentRoute.value.path).toBe('/projects')
    await router.push('/settings/global')
    expect(router.currentRoute.value.path).toBe('/settings/global')
  })

  it.each([['/settings/project', projectSession], ['/group/settings', groupSession]] as const)('opens %s on its general page', async (path, session) => {
    withSession(session)
    const router = createAppRouter(createMemoryHistory())
    await router.push(path)
    expect(router.currentRoute.value.path).toBe(`${path}/general`)
  })

  it('routes the calendar pages of project and group to one view with their owner', async () => {
    const router = createAppRouter(createMemoryHistory())
    for (const [path, own, title] of [
      ['/settings/project/calendar', 'project', '專案設定 · 曆法 Project settings · Calendar'],
      ['/group/settings/calendar', 'group', '群組設定 · 曆法 Group settings · Calendar'],
    ] as const) {
      const matched = router.resolve(path).matched
      expect(matched).toHaveLength(1)
      expect(matched[0]?.meta.title).toBe(title)
      const load = matched[0]?.components?.default as () => Promise<{ default: unknown }>
      expect((await load()).default).toBe(CalendarSettingsView)
      expect(matched[0]?.props.default).toEqual({ own })
    }
  })

  it('routes the group general and members pages under the group settings', async () => {
    const router = createAppRouter(createMemoryHistory())
    for (const [path, title, view] of [
      ['/group/settings/general', '群組設定 · 一般 Group settings · General', GroupGeneralSettingsView],
      ['/group/settings/members', '群組設定 · 成員專案 Group settings · Members', GroupMembersSettingsView],
    ] as const) {
      const matched = router.resolve(path).matched
      expect(matched).toHaveLength(1)
      expect(matched[0]?.meta.title).toBe(title)
      const load = matched[0]?.components?.default as () => Promise<{ default: unknown }>
      expect((await load()).default).toBe(view)
    }
  })

  it('keeps a group session on the group general and members pages', async () => {
    withSession(groupSession)
    const router = createAppRouter(createMemoryHistory())
    for (const path of ['/group/settings/general', '/group/settings/members']) {
      await router.push(path)
      expect(router.currentRoute.value.path).toBe(path)
    }
  })

  it('sends a project session on the group general and members pages to /overview', async () => {
    withSession(projectSession)
    const router = createAppRouter(createMemoryHistory())
    for (const path of ['/group/settings/general', '/group/settings/members']) {
      await router.push(path)
      expect(router.currentRoute.value.path).toBe('/overview')
    }
  })

  it('routes /settings/project/metadata to the metadata view inside the project settings', async () => {
    const router = createAppRouter(createMemoryHistory())
    const matched = router.resolve('/settings/project/metadata').matched
    expect(matched).toHaveLength(1)
    expect(matched[0]?.meta.title).toBe('專案設定 · 中繼資料 Project settings · Metadata')
    const load = matched[0]?.components?.default as () => Promise<{ default: unknown }>
    expect((await load()).default).toBe(MetadataSettingsView)
  })

  it('routes /settings/project/general to the general view inside the project settings', async () => {
    const router = createAppRouter(createMemoryHistory())
    const matched = router.resolve('/settings/project/general').matched
    expect(matched).toHaveLength(1)
    expect(matched[0]?.meta.title).toBe('專案設定 · 一般 Project settings · General')
    const load = matched[0]?.components?.default as () => Promise<{ default: unknown }>
    expect((await load()).default).toBe(GeneralSettingsView)
  })

  it('routes /settings/global explicitly to the global settings view', async () => {
    const router = createAppRouter(createMemoryHistory())
    const matched = router.resolve('/settings/global').matched
    expect(matched).toHaveLength(1)
    expect(matched[0]?.meta.public).toBe(true)
    expect(matched[0]?.meta.title).toBe('全域設定 Global settings')
    const load = matched[0]?.components?.default as () => Promise<{ default: unknown }>
    const module = await load()
    expect(module.default).toBe(GlobalSettingsView)
  })

  it('sends a project session on a group path to /overview', async () => {
    withSession(projectSession)
    const router = createAppRouter(createMemoryHistory())
    await router.push('/group/db')
    expect(router.currentRoute.value.path).toBe('/overview')
  })

  it('sends a group session on a project path to /group/overview', async () => {
    withSession(groupSession)
    const router = createAppRouter(createMemoryHistory())
    await router.push('/write')
    expect(router.currentRoute.value.path).toBe('/group/overview')
  })

  it('keeps a group session on the group graph path', async () => {
    withSession(groupSession)
    const router = createAppRouter(createMemoryHistory())
    await router.push('/group/graph')
    expect(router.currentRoute.value.path).toBe('/group/graph')
    expect(router.currentRoute.value.meta.title).toBe('關係圖 Graph')
  })

  it('sends a project session on the group graph path to /overview', async () => {
    withSession(projectSession)
    const router = createAppRouter(createMemoryHistory())
    await router.push('/group/graph')
    expect(router.currentRoute.value.path).toBe('/overview')
  })

  it('keeps the project graph path reachable for a project session only', async () => {
    withSession(projectSession)
    const router = createAppRouter(createMemoryHistory())
    await router.push('/graph')
    expect(router.currentRoute.value.path).toBe('/graph')
  })

  it('keeps a group session on a group path', async () => {
    withSession(groupSession)
    const router = createAppRouter(createMemoryHistory())
    await router.push('/group/db')
    expect(router.currentRoute.value.path).toBe('/group/db')
  })
})
