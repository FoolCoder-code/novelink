import { createPinia, setActivePinia } from 'pinia'
import { expect, it } from 'vitest'
import { useSessionStore } from '@/stores/session'
import { useEntryNavigation } from './useEntryNavigation'

it.each([
  ['project', '/db/t1/e1'],
  ['group', '/group/db/t1/e1'],
] as const)('opens an entry of a %s on its profile', (kind, path) => {
  setActivePinia(createPinia())
  useSessionStore().info = { kind, path: '/p', id: 'p1', name: 'N', groupStatus: null, groupId: null, groupFolder: null }
  expect(useEntryNavigation().entryPath('t1', 'e1')).toBe(path)
})
