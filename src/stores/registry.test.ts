import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  archiveRegistryProject,
  deleteRegistryGroup,
  forgetRegistryGroup,
  forgetRegistryProject,
  listRegistryGroups,
  listRegistryProjects,
  type GroupRecord,
  type ProjectRecord,
} from '@/api/registry'
import { useToastStore } from '@/stores/toast'
import { useRegistryStore } from './registry'

vi.mock('@/api/registry')

const project: ProjectRecord = {
  id: 'p1',
  path: '/p/novel',
  name: '灰港之夜',
  groupId: null,
  archived: false,
  lastOpened: 1,
  wordCount: 100,
  entryCount: 2,
  missing: false,
}

const group: GroupRecord = {
  id: 'g1',
  path: '/g/world',
  name: '灰港宇宙',
  lastOpened: 1,
  projectCount: 1,
  missing: false,
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(listRegistryProjects).mockResolvedValue([project])
  vi.mocked(listRegistryGroups).mockResolvedValue([group])
})

describe('registry store', () => {
  it('loads projects and groups', async () => {
    const store = useRegistryStore()
    await store.load()
    expect(store.projects).toEqual([project])
    expect(store.groups).toEqual([group])
    expect(store.loading).toBe(false)
    expect(store.error).toBeNull()
  })

  it('sets error instead of throwing when load fails', async () => {
    vi.mocked(listRegistryGroups).mockRejectedValue({ code: 'sqlite', message: '讀取失敗' })
    const store = useRegistryStore()
    await expect(store.load()).resolves.toBeUndefined()
    expect(store.error).toBe('讀取失敗')
    expect(store.loading).toBe(false)
  })

  it('archives a project and reloads', async () => {
    vi.mocked(archiveRegistryProject).mockResolvedValue()
    const store = useRegistryStore()
    await store.archive('p1', true)
    expect(archiveRegistryProject).toHaveBeenCalledWith('p1', true)
    expect(listRegistryProjects).toHaveBeenCalledTimes(1)
  })

  it('forgets a project and reloads', async () => {
    vi.mocked(forgetRegistryProject).mockResolvedValue()
    const store = useRegistryStore()
    await store.forgetProject('p1')
    expect(forgetRegistryProject).toHaveBeenCalledWith('p1')
    expect(listRegistryGroups).toHaveBeenCalledTimes(1)
  })

  it('forgets a group and reloads', async () => {
    vi.mocked(forgetRegistryGroup).mockResolvedValue()
    const store = useRegistryStore()
    await store.forgetGroup('g1')
    expect(forgetRegistryGroup).toHaveBeenCalledWith('g1')
    expect(listRegistryProjects).toHaveBeenCalledTimes(1)
  })

  it('deletes a group and reloads', async () => {
    vi.mocked(deleteRegistryGroup).mockResolvedValue()
    const store = useRegistryStore()
    await store.deleteGroup('g1')
    expect(deleteRegistryGroup).toHaveBeenCalledWith('g1')
    expect(listRegistryGroups).toHaveBeenCalledTimes(1)
  })

  it('shows a refused group delete as one toast that names the projects', async () => {
    vi.mocked(deleteRegistryGroup).mockRejectedValue({ code: 'groupHasData', message: '灰港之夜' })
    const store = useRegistryStore()
    await store.deleteGroup('g1')
    expect(useToastStore().current).toMatchObject({ kind: 'error' })
    expect(useToastStore().current?.text).toContain('灰港之夜')
    expect(listRegistryGroups).not.toHaveBeenCalled()
    useToastStore().clear()
  })

  it('tells the user to close the window when the group is open', async () => {
    vi.mocked(deleteRegistryGroup).mockRejectedValue({ code: 'groupInUse', message: '' })
    await useRegistryStore().deleteGroup('g1')
    expect(useToastStore().current?.text).toContain('關閉')
    useToastStore().clear()
  })

  it('keeps the error and skips reload when a mutation fails', async () => {
    vi.mocked(archiveRegistryProject).mockRejectedValue({ code: 'notFound', message: '找不到專案' })
    const store = useRegistryStore()
    await store.archive('p1', true)
    expect(store.error).toBe('找不到專案')
    expect(listRegistryProjects).not.toHaveBeenCalled()
  })

  it('pushes a toast when a load fails', async () => {
    vi.mocked(listRegistryProjects).mockRejectedValue({ code: 'sqlite', message: '讀取失敗' })
    await useRegistryStore().load()
    expect(useToastStore().current).toMatchObject({ text: '讀取失敗', kind: 'error' })
    useToastStore().clear()
  })

  it('pushes a toast when a mutation fails', async () => {
    vi.mocked(archiveRegistryProject).mockRejectedValue({ code: 'notFound', message: '找不到專案' })
    await useRegistryStore().archive('p1', true)
    expect(useToastStore().current).toMatchObject({ text: '找不到專案', kind: 'error' })
    useToastStore().clear()
  })
})
