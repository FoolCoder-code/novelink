import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PROJECT_META_EMPTY, getProjectMeta, setProjectMeta, type ProjectMeta } from '@/api/projectMeta'
import { useProjectMetadataStore } from './projectMetadata'

vi.mock('@/api/projectMeta', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/projectMeta')>()),
  getProjectMeta: vi.fn(),
  setProjectMeta: vi.fn(),
}))

const stored: ProjectMeta = { ...PROJECT_META_EMPTY, title: '灰港之夜', subjects: ['奇幻'] }

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
})

describe('useProjectMetadataStore', () => {
  it('starts empty and loads the stored metadata', async () => {
    const store = useProjectMetadataStore()
    expect(store.saved).toEqual(PROJECT_META_EMPTY)
    vi.mocked(getProjectMeta).mockResolvedValue(stored)
    await expect(store.load()).resolves.toEqual(stored)
    expect(store.saved).toEqual(stored)
  })

  it('replaces the state with the backend answer after a save', async () => {
    const store = useProjectMetadataStore()
    vi.mocked(setProjectMeta).mockResolvedValue({ ...stored, author: 'Pac' })
    await expect(store.save({ ...stored, author: 'Pac' })).resolves.toEqual({ ...stored, author: 'Pac' })
    expect(setProjectMeta).toHaveBeenCalledWith({ ...stored, author: 'Pac' })
    expect(store.saved.author).toBe('Pac')
  })

  it('keeps the previous state when a save fails', async () => {
    const store = useProjectMetadataStore()
    vi.mocked(getProjectMeta).mockResolvedValue(stored)
    await store.load()
    vi.mocked(setProjectMeta).mockRejectedValue(new Error('invalid'))
    await expect(store.save({ ...stored, language: 'x!' })).rejects.toThrow('invalid')
    expect(store.saved).toEqual(stored)
  })
})
