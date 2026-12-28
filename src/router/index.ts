import { createRouter, createWebHashHistory, type RouteMeta, type RouteRecordRaw, type RouterHistory } from 'vue-router'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'
import { useLabel } from '@/i18n/label'
import { navigationFor, type NavScope } from '@/shell/navigation'

declare module 'vue-router' {
  interface RouteMeta {
    title?: string
    /** Reachable without an open session. */
    public?: boolean
    /** Shows the shell sidebar pane. */
    sidebar?: boolean
  }
}

const scopes: NavScope[] = ['project', 'group']
const publicPaths = new Set(['/projects'])
const dbPrefixes = ['/db', '/group/db']
const timelinePaths = ['/timeline', '/group/timeline']
const graphPaths = ['/graph', '/group/graph']

/** The title is read at navigation time, so a route opened after a language switch shows the new text. */
function titledMeta(title: () => string, rest: Omit<RouteMeta, 'title'> = {}): RouteMeta {
  return {
    ...rest,
    get title() {
      return title()
    },
  }
}

function stubRoutes(): RouteRecordRaw[] {
  const seen = new Set<string>([
    '/overview',
    '/group/overview',
    '/projects',
    '/settings/global',
    '/settings/project',
    '/group/settings',
    '/write',
    ...dbPrefixes,
    ...timelinePaths,
    ...graphPaths,
  ])
  const routes: RouteRecordRaw[] = []
  for (const scope of scopes) {
    const { top, bottom } = navigationFor(scope)
    for (const item of [...top, ...bottom]) {
      if (seen.has(item.to)) continue
      seen.add(item.to)
      routes.push({
        path: item.to,
        component: () => import('@/views/StubView.vue'),
        meta: titledMeta(() => item.label, { public: publicPaths.has(item.to) }),
      })
    }
  }
  return routes
}

function writeRoutes(): RouteRecordRaw[] {
  return [
    {
      path: '/write/:sceneId?',
      component: () => import('@/views/WriteView.vue'),
      meta: titledMeta(() => useLabel()('寫作', 'Writing'), { sidebar: true }),
    },
    {
      path: '/write/:sceneId/history',
      component: () => import('@/views/WriteHistoryView.vue'),
      meta: titledMeta(() => useLabel()('版本歷程', 'Version history')),
    },
  ]
}

function graphRoutes(): RouteRecordRaw[] {
  return graphPaths.map((path) => ({
    path,
    component: () => import('@/views/GraphView.vue'),
    meta: titledMeta(() => useLabel()('關係圖', 'Graph'), { sidebar: true }),
  }))
}

function timelineRoutes(): RouteRecordRaw[] {
  return timelinePaths.map((path) => ({
    path,
    component: () => import('@/views/TimelineView.vue'),
    meta: titledMeta(() => useLabel()('時間軸', 'Timeline'), { sidebar: true }),
  }))
}

// Opens the first type when the bare prefix is entered and types exist.
async function firstTypeRedirect(prefix: string): Promise<string | undefined> {
  const db = useDbStore()
  if (db.types.length === 0) await db.loadTypes()
  const first = db.types[0]
  return first ? `${prefix}/${first.entryType.id}` : undefined
}

// Static segments (`slots`) must come before the `:typeId` catch-all.
function dbRoutes(prefix: string): RouteRecordRaw[] {
  return [
    {
      path: prefix,
      component: () => import('@/views/db/DbLayout.vue'),
      meta: titledMeta(() => useLabel()('設定庫', 'DB'), { sidebar: true }),
      children: [
        {
          path: '',
          component: () => import('@/views/db/DbEmptyDetail.vue'),
          props: {
            get message() {
              return useLabel()('尚無類型。請先新增類型。', 'No types yet. Add a type first.')
            },
            showNewType: true,
          },
          beforeEnter: () => firstTypeRedirect(prefix),
        },
        {
          path: 'unknown-type',
          component: () => import('@/views/db/DbUnknownTypeView.vue'),
        },
        {
          path: ':typeId/slots',
          component: () => import('@/views/db/DbSlotsView.vue'),
        },
        {
          path: ':typeId',
          component: () => import('@/views/db/DbTypeView.vue'),
          children: [
            { path: '', component: () => import('@/views/db/DbEmptyDetail.vue') },
            {
              path: ':entryId',
              component: () => import('@/views/db/DbEntryLayout.vue'),
              children: [
                { path: '', component: () => import('@/views/db/DbEntryView.vue'), meta: { entryTab: 'profile' } },
                { path: 'relations', component: () => import('@/views/db/DbRelationsView.vue'), meta: { entryTab: 'relations' } },
                { path: 'appearances', component: () => import('@/views/db/DbAppearancesView.vue'), meta: { entryTab: 'appearances' } },
              ],
            },
          ],
        },
      ],
    },
  ]
}

export function createAppRouter(history: RouterHistory = createWebHashHistory()) {
  const router = createRouter({
    history,
    routes: [
      { path: '/', redirect: '/overview' },
      { path: '/overview', component: () => import('@/views/OverviewView.vue') },
      {
        path: '/group/overview',
        component: () => import('@/views/OverviewView.vue'),
        meta: titledMeta(() => useLabel()('概覽', 'Overview')),
      },
      {
        path: '/projects',
        component: () => import('@/views/ProjectsView.vue'),
        meta: titledMeta(() => useLabel()('專案', 'Projects'), { public: true }),
      },
      {
        path: '/settings/global',
        component: () => import('@/views/GlobalSettingsView.vue'),
        meta: titledMeta(() => useLabel()('全域設定', 'Global settings'), { public: true }),
      },
      {
        path: '/settings/project',
        redirect: '/settings/project/general',
      },
      {
        path: '/settings/project/calendar',
        component: () => import('@/views/settings/CalendarSettingsView.vue'),
        props: { own: 'project' },
        meta: titledMeta(() => useLabel()('專案設定 · 曆法', 'Project settings · Calendar')),
      },
      {
        path: '/settings/project/metadata',
        component: () => import('@/views/settings/MetadataSettingsView.vue'),
        meta: titledMeta(() => useLabel()('專案設定 · 中繼資料', 'Project settings · Metadata')),
      },
      {
        path: '/settings/project/general',
        component: () => import('@/views/settings/GeneralSettingsView.vue'),
        meta: titledMeta(() => useLabel()('專案設定 · 一般', 'Project settings · General')),
      },
      {
        path: '/settings/project/location',
        component: () => import('@/views/settings/ProjectLocationSettingsView.vue'),
        meta: titledMeta(() => useLabel()('專案設定 · 群組與位置', 'Project settings · Group and location')),
      },
      {
        path: '/settings/project/export',
        component: () => import('@/views/settings/ProjectExportSettingsView.vue'),
        meta: titledMeta(() => useLabel()('專案設定 · 別名與匯出', 'Project settings · Aliases and export')),
      },
      {
        path: '/settings/project/danger',
        component: () => import('@/views/settings/ProjectDangerSettingsView.vue'),
        meta: titledMeta(() => useLabel()('專案設定 · 危險區', 'Project settings · Danger zone')),
      },
      {
        path: '/group/settings',
        redirect: '/group/settings/general',
      },
      {
        path: '/group/settings/calendar',
        component: () => import('@/views/settings/CalendarSettingsView.vue'),
        props: { own: 'group' },
        meta: titledMeta(() => useLabel()('群組設定 · 曆法', 'Group settings · Calendar')),
      },
      {
        path: '/group/settings/general',
        component: () => import('@/views/settings/GroupGeneralSettingsView.vue'),
        meta: titledMeta(() => useLabel()('群組設定 · 一般', 'Group settings · General')),
      },
      {
        path: '/group/settings/members',
        component: () => import('@/views/settings/GroupMembersSettingsView.vue'),
        meta: titledMeta(() => useLabel()('群組設定 · 成員專案', 'Group settings · Members')),
      },
      ...dbRoutes('/db'),
      ...dbRoutes('/group/db'),
      ...writeRoutes(),
      ...timelineRoutes(),
      ...graphRoutes(),
      ...stubRoutes(),
      // An unknown path lands on the overview; the guard below sends a group or a closed session to its own home.
      { path: '/:pathMatch(.*)*', redirect: '/overview' },
    ],
  })

  router.beforeEach(async (to) => {
    const session = useSessionStore()
    await session.ensureHydrated()
    if (to.meta.public) return true
    if (!session.hasSession) return '/projects'
    const inGroup = to.path.startsWith('/group')
    if (session.kind === 'group' && !inGroup) return '/group/overview'
    if (session.kind === 'project' && inGroup) return '/overview'
    return true
  })

  return router
}

export const router = createAppRouter()
