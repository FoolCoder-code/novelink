import { createRouter, createWebHashHistory, type RouteRecordRaw, type RouterHistory } from 'vue-router'
import { useSessionStore } from '@/stores/session'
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
const publicPaths = new Set(['/projects', '/settings/global'])

function stubRoutes(): RouteRecordRaw[] {
  const seen = new Set<string>(['/overview', '/projects'])
  const routes: RouteRecordRaw[] = []
  for (const scope of scopes) {
    const { top, bottom } = navigationFor(scope)
    for (const item of [...top, ...bottom]) {
      if (seen.has(item.to)) continue
      seen.add(item.to)
      routes.push({
        path: item.to,
        component: () => import('@/views/StubView.vue'),
        meta: { title: item.label, public: publicPaths.has(item.to) },
      })
    }
  }
  return routes
}

export function createAppRouter(history: RouterHistory = createWebHashHistory()) {
  const router = createRouter({
    history,
    routes: [
      { path: '/', redirect: '/overview' },
      { path: '/overview', component: () => import('@/views/OverviewView.vue') },
      {
        path: '/projects',
        component: () => import('@/views/ProjectsView.vue'),
        meta: { title: '專案 Projects', public: true },
      },
      ...stubRoutes(),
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
