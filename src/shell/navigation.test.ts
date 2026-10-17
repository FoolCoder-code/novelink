import { Clock, Database, FolderOpen, LayoutGrid, PenLine, Settings, Share2, SlidersHorizontal, Users } from 'lucide-vue-next'
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it } from 'vitest'
import { useLanguageStore } from '@/stores/language'
import { currentNavId, navigationFor, type NavScope } from './navigation'

const ids = (scope: NavScope) => {
  const { top, bottom } = navigationFor(scope)
  return { top: top.map((i) => i.id), bottom: bottom.map((i) => i.id) }
}

describe('navigation labels', () => {
  it('follow the language store when it changes', () => {
    setActivePinia(createPinia())
    const language = useLanguageStore()
    language.setPrimary('en')
    language.setSecondary('off')
    try {
      expect(navigationFor('project').top[1].label).toBe('Writing')
    } finally {
      language.setPrimary('zh-Hant')
      language.setSecondary('en')
    }
  })
})

describe('navigationFor', () => {
  it('lists project scope ids in order', () => {
    expect(ids('project')).toEqual({
      top: ['overview', 'write', 'db', 'timeline', 'graph'],
      bottom: ['projects', 'project-settings', 'global-settings'],
    })
  })

  it('lists group scope ids in order', () => {
    expect(ids('group')).toEqual({
      top: ['overview', 'db', 'timeline', 'graph'],
      bottom: ['projects', 'group-settings', 'global-settings'],
    })
  })

  it('keeps ids unique within each scope', () => {
    for (const scope of ['project', 'group'] as const) {
      const { top, bottom } = ids(scope)
      const all = [...top, ...bottom]
      expect(new Set(all).size).toBe(all.length)
    }
  })

  it('gives every item a Lucide icon and a path starting with /', () => {
    for (const scope of ['project', 'group'] as const) {
      const { top, bottom } = navigationFor(scope)
      for (const item of [...top, ...bottom]) {
        expect(item.icon).toBeTruthy()
        expect(item.to.startsWith('/')).toBe(true)
      }
    }
  })

  it('maps the specified icons', () => {
    const project = navigationFor('project')
    expect(project.top[0].icon).toBe(LayoutGrid)
    expect(project.top[1].icon).toBe(PenLine)
    expect(project.top[2].icon).toBe(Database)
    expect(project.top[3].icon).toBe(Clock)
    expect(project.top[4].icon).toBe(Share2)
    expect(project.bottom[0].icon).toBe(FolderOpen)
    expect(project.bottom[1].icon).toBe(SlidersHorizontal)
    expect(project.bottom[2].icon).toBe(Settings)
    expect(navigationFor('group').bottom[1].icon).toBe(Users)
    expect(navigationFor('group').top[3].icon).toBe(Share2)
  })

  it('gives the group graph the same label and path as the project graph', () => {
    setActivePinia(createPinia())
    const group = navigationFor('group').top[3]
    expect(group.label).toBe('關係圖 Graph')
    expect(group.to).toBe('/group/graph')
    expect(navigationFor('project').top[4].to).toBe('/graph')
  })
})

describe('currentNavId', () => {
  it('matches an exact path', () => {
    expect(currentNavId('project', '/write')).toBe('write')
  })

  it('matches a nested path to its parent item', () => {
    expect(currentNavId('project', '/db/character/1')).toBe('db')
  })

  it('matches settings paths', () => {
    expect(currentNavId('project', '/settings/project')).toBe('project-settings')
    expect(currentNavId('project', '/settings/global')).toBe('global-settings')
  })

  it('prefers the longest matching path', () => {
    expect(currentNavId('group', '/group/db/x')).toBe('db')
    expect(currentNavId('group', '/group/settings')).toBe('group-settings')
  })

  it('matches the group graph path', () => {
    expect(currentNavId('group', '/group/graph')).toBe('graph')
    expect(currentNavId('project', '/group/graph')).toBe('')
  })

  it('does not match a path that only shares a text prefix', () => {
    expect(currentNavId('project', '/overviews')).toBe('')
  })

  it('returns an empty string for an unknown path', () => {
    expect(currentNavId('project', '/nope')).toBe('')
    expect(currentNavId('group', '/settings/project')).toBe('')
  })
})
