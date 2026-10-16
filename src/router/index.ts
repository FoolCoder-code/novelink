import { createRouter, createWebHashHistory, type RouteRecordRaw, type RouterHistory } from 'vue-router'
import { navigationFor, type NavScope } from '@/shell/navigation'

declare module 'vue-router' {
  interface RouteMeta {
    title?: string
  }
}

const scopes: NavScope[] = ['project', 'group']

function stubRoutes(): RouteRecordRaw[] {
  const seen = new Set<string>(['/overview'])
  const routes: RouteRecordRaw[] = []
  for (const scope of scopes) {
    const { top, bottom } = navigationFor(scope)
    for (const item of [...top, ...bottom]) {
      if (seen.has(item.to)) continue
      seen.add(item.to)
      routes.push({
        path: item.to,
        component: () => import('@/views/StubView.vue'),
        meta: { title: item.label },
      })
    }
  }
  return routes
}

export function createAppRouter(history: RouterHistory = createWebHashHistory()) {
  return createRouter({
    history,
    routes: [
      { path: '/', redirect: '/overview' },
      { path: '/overview', component: () => import('@/views/OverviewView.vue') },
      ...stubRoutes(),
    ],
  })
}

export const router = createAppRouter()
