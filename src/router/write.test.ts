import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { beforeEach, describe, expect, it } from 'vitest'
import type { SessionInfo } from '@/api/session'
import { useSessionStore } from '@/stores/session'
import { createAppRouter } from './index'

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

function openSession(info: SessionInfo) {
  const session = useSessionStore()
  session.info = info
  session.hydrated = true
}

beforeEach(() => {
  setActivePinia(createPinia())
})

describe('write routes', () => {
  it('serves /write and /write/:sceneId from the writing view with the sidebar', async () => {
    openSession(projectSession)
    const router = createAppRouter(createMemoryHistory())

    await router.push('/write/s1')
    const matched = router.currentRoute.value.matched
    expect(router.currentRoute.value.params.sceneId).toBe('s1')
    expect(matched.at(-1)?.path).toBe('/write/:sceneId?')
    expect(matched.at(-1)?.meta.sidebar).toBe(true)

    await router.push('/write')
    expect(router.currentRoute.value.path).toBe('/write')
    expect(router.currentRoute.value.params.sceneId).toBeUndefined()
  })

  it('has the writing route and its history route, with no leftover stub for /write', () => {
    openSession(projectSession)
    const router = createAppRouter(createMemoryHistory())
    const writeRoutes = router.getRoutes().filter((route) => route.path.startsWith('/write'))
    expect(writeRoutes.map((route) => route.path).sort()).toEqual(['/write/:sceneId/history', '/write/:sceneId?'])
  })

  it('serves the version history of a scene without the sidebar', async () => {
    openSession(projectSession)
    const router = createAppRouter(createMemoryHistory())

    await router.push('/write/s1/history')
    const matched = router.currentRoute.value.matched
    expect(router.currentRoute.value.params.sceneId).toBe('s1')
    expect(matched.at(-1)?.path).toBe('/write/:sceneId/history')
    expect(matched.at(-1)?.meta.sidebar).toBeUndefined()
  })

  it('redirects a group window away from the manuscript to its overview', async () => {
    openSession(groupSession)
    const router = createAppRouter(createMemoryHistory())

    await router.push('/write/s1')
    expect(router.currentRoute.value.path).toBe('/group/overview')

    await router.push('/write')
    expect(router.currentRoute.value.path).toBe('/group/overview')
  })
})
