import { createMemoryHistory } from 'vue-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAppRouter } from './index'

const paths = () => createAppRouter(createMemoryHistory()).getRoutes().map((r) => r.path)

afterEach(() => vi.unstubAllEnvs())

describe('development-only routes', () => {
  it('registers the UI gallery while developing', () => {
    vi.stubEnv('DEV', true)
    expect(paths()).toContain('/dev/ui')
  })

  it('leaves the UI gallery out of a production build', () => {
    vi.stubEnv('DEV', false)
    expect(paths()).not.toContain('/dev/ui')
  })

  it('opens the UI gallery without a project session', async () => {
    vi.stubEnv('DEV', true)
    const route = createAppRouter(createMemoryHistory()).getRoutes().find((r) => r.path === '/dev/ui')
    expect(route?.meta.public).toBe(true)
  })
})
