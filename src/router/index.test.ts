import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { sessionInfo, type SessionInfo } from '@/api/session'
import { navigationFor, type NavScope } from '@/shell/navigation'
import { createAppRouter } from './index'

vi.mock('@/api/session')

const scopes: NavScope[] = ['project', 'group']

const projectSession: SessionInfo = {
  kind: 'project',
  path: '/p/novel',
  id: 'p1',
  name: '長篇 Novel',
  groupStatus: 'none',
}

const groupSession: SessionInfo = {
  kind: 'group',
  path: '/g/world',
  id: 'g1',
  name: '世界觀 World',
  groupStatus: null,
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

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
})

describe('app router', () => {
  it('redirects / to /overview', async () => {
    withSession(projectSession)
    const router = createAppRouter(createMemoryHistory())
    await router.push('/')
    expect(router.currentRoute.value.path).toBe('/overview')
  })

  it('resolves every nav target in both scopes', () => {
    const router = createAppRouter(createMemoryHistory())
    for (const item of allItems()) {
      expect(router.resolve(item.to).matched.length, item.to).toBeGreaterThan(0)
    }
  })

  it('registers each path only once', () => {
    const router = createAppRouter(createMemoryHistory())
    const paths = router.getRoutes().map((r) => r.path)
    expect(new Set(paths).size).toBe(paths.length)
  })

  it('gives every stub route a title taken from its nav label', () => {
    const router = createAppRouter(createMemoryHistory())
    for (const item of allItems()) {
      if (item.to === '/overview') continue
      expect(router.resolve(item.to).meta.title, item.to).toBe(item.label)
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

  it('keeps a group session on a group path', async () => {
    withSession(groupSession)
    const router = createAppRouter(createMemoryHistory())
    await router.push('/group/db')
    expect(router.currentRoute.value.path).toBe('/group/db')
  })
})
