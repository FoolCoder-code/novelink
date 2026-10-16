import { createMemoryHistory } from 'vue-router'
import { describe, expect, it } from 'vitest'
import { navigationFor, type NavScope } from '@/shell/navigation'
import { createAppRouter } from './index'

const scopes: NavScope[] = ['project', 'group']

function allItems() {
  return scopes.flatMap((scope) => {
    const { top, bottom } = navigationFor(scope)
    return [...top, ...bottom]
  })
}

describe('app router', () => {
  it('redirects / to /overview', async () => {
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
})
