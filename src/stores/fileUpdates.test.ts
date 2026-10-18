import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import { useFileUpdatesStore } from './fileUpdates'

vi.mock('@/api/registry')

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(setSetting).mockResolvedValue(undefined)
})

describe('file updates store', () => {
  it('checks for updates by default', async () => {
    vi.mocked(getSetting).mockResolvedValue(null)
    const store = useFileUpdatesStore()
    await store.load()
    expect(getSetting).toHaveBeenCalledWith('autoCheckUpdates')
    expect(store.autoCheck).toBe(true)
  })

  it('reads a stored false and ignores a non-boolean', async () => {
    vi.mocked(getSetting).mockResolvedValue('false')
    const store = useFileUpdatesStore()
    await store.load()
    expect(store.autoCheck).toBe(false)
    vi.mocked(getSetting).mockResolvedValue('1')
    await store.load()
    expect(store.autoCheck).toBe(true)
  })

  it('saves the switch under its own key', async () => {
    const store = useFileUpdatesStore()
    await store.setAutoCheck(false)
    expect(store.autoCheck).toBe(false)
    expect(setSetting).toHaveBeenCalledWith('autoCheckUpdates', 'false')
  })
})
