import { describe, expect, it } from 'vitest'
import { checkRoutes, DESIGN_NAMES, ROUTES, routeUrl, unmappedDesigns, type Route } from './routes.ts'

const options = { base: 'http://localhost:1420/', theme: 'light', lang: 'zh+en' } as const

describe('route table', () => {
  it('has no problems', () => {
    expect(checkRoutes()).toEqual([])
  })

  it('maps only known design boards, at most once each', () => {
    const mapped = ROUTES.map((route) => route.design).filter((name) => name !== null)
    expect(new Set(mapped).size).toBe(mapped.length)
    for (const name of mapped) expect(DESIGN_NAMES).toContain(name)
  })

  it('lists the boards that have no route', () => {
    const missing = unmappedDesigns()
    expect(missing).toContain('SettingsEditor')
    expect(missing).not.toContain('Overview')
  })

  it('reports duplicate names and bad combos', () => {
    const broken: Route[] = [
      { name: 'a', kind: 'project', hash: '/x', design: 'Main' },
      { name: 'a', kind: 'project', hash: 'x', design: 'Main', mock: { key: 'ctrl-k' } },
    ]
    const problems = checkRoutes(broken)
    expect(problems.join('\n')).toMatch(/duplicate route name a/)
    expect(problems.join('\n')).toMatch(/mapped twice/)
    expect(problems.join('\n')).toMatch(/must start with/)
    expect(problems.join('\n')).toMatch(/not a combo/)
  })

  it('builds URLs with mock switches before the hash', () => {
    const route = ROUTES.find((r) => r.name === 'write-palette')!
    const url = routeUrl(route, options)
    expect(url).toBe('http://localhost:1420/?mock&theme=light&lang=zh%2Ben&key=mod%2Bk#/write/sc-3-2')
  })

  it('adds the group kind and the font base', () => {
    const route = ROUTES.find((r) => r.name === 'group-overview')!
    const url = routeUrl(route, { ...options, fontBase: 'http://127.0.0.1:9/fonts' })
    expect(url).toContain('&kind=group')
    expect(url).toContain('&fontBase=http%3A%2F%2F127.0.0.1%3A9%2Ffonts')
    expect(url.endsWith('#/group/overview')).toBe(true)
  })

  it('gives every route a file-safe name', () => {
    for (const route of ROUTES) expect(route.name).toMatch(/^[a-z0-9-]+$/)
  })
})
