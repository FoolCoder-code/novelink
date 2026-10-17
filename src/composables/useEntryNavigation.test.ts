import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { useEntryTabStore } from '@/stores/entryTab'
import { useSessionStore } from '@/stores/session'
import { useEntryNavigation } from './useEntryNavigation'

beforeEach(() => {
  setActivePinia(createPinia())
})

describe('useEntryNavigation', () => {
  it('opens the profile tab without a suffix by default', () => {
    useSessionStore().info = { kind: 'project', path: '/p', id: 'p1', name: 'N', groupStatus: null, groupId: null, groupFolder: null }
    expect(useEntryNavigation().entryPath('t1', 'e1')).toBe('/db/t1/e1')
  })

  it('appends the remembered tab', () => {
    useSessionStore().info = { kind: 'project', path: '/p', id: 'p1', name: 'N', groupStatus: null, groupId: null, groupFolder: null }
    useEntryTabStore().remember('relations')
    expect(useEntryNavigation().entryPath('t1', 'e2')).toBe('/db/t1/e2/relations')
  })

  it('uses the group DB prefix in group scope', () => {
    useSessionStore().info = { kind: 'group', path: '/g', id: 'g1', name: 'G', groupStatus: null, groupId: null, groupFolder: '/g' }
    useEntryTabStore().remember('appearances')
    expect(useEntryNavigation().entryPath('t1', 'e1')).toBe('/group/db/t1/e1/appearances')
  })

  it('falls back to profile when the entry does not offer the remembered tab', () => {
    useSessionStore().info = { kind: 'project', path: '/p', id: 'p1', name: 'N', groupStatus: null, groupId: null, groupFolder: null }
    useEntryTabStore().remember('relations')
    expect(useEntryNavigation().entryPath('t1', 'e1', ['profile'])).toBe('/db/t1/e1')
  })
})
