import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import { useToastStore } from '@/stores/toast'
import { useSnapshotSettingsStore } from './snapshotSettings'

vi.mock('@/api/registry')

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(getSetting).mockResolvedValue(null)
  vi.mocked(setSetting).mockResolvedValue(undefined)
})

describe('snapshot settings store', () => {
  it('starts at the backend defaults when nothing is stored', async () => {
    const store = useSnapshotSettingsStore()
    await store.load()
    expect(store.settings).toEqual({ mergeWindowMinutes: 30, retention: 200 })
  })

  it('reads stored values and falls back per key when they are invalid', async () => {
    const stored: Record<string, string> = {
      snapshotMergeWindowMinutes: '90',
      snapshotRetention: '1.5',
    }
    vi.mocked(getSetting).mockImplementation(async (key) => stored[key] ?? null)
    const store = useSnapshotSettingsStore()
    await store.load()
    expect(store.mergeWindowMinutes).toBe(90)
    expect(store.retention).toBe(200)
  })

  it('saves a valid value and exposes it in settings', async () => {
    const store = useSnapshotSettingsStore()
    expect(await store.setMergeWindowMinutes(45)).toBe(true)
    expect(setSetting).toHaveBeenCalledWith('snapshotMergeWindowMinutes', '45')
    expect(store.settings).toEqual({ mergeWindowMinutes: 45, retention: 200 })
  })

  it('clamps whole numbers out of range to the nearest bound', async () => {
    const store = useSnapshotSettingsStore()
    await store.setMergeWindowMinutes(5000)
    await store.setRetention(0)
    expect(store.mergeWindowMinutes).toBe(1440)
    expect(store.retention).toBe(1)
    expect(setSetting).toHaveBeenCalledWith('snapshotMergeWindowMinutes', '1440')
    expect(setSetting).toHaveBeenCalledWith('snapshotRetention', '1')
  })

  it.each([NaN, 2.5])('keeps the old value for %j, returns false, and shows one message', async (value) => {
    const store = useSnapshotSettingsStore()
    const toast = useToastStore()
    expect(await store.setRetention(value)).toBe(false)
    expect(store.retention).toBe(200)
    expect(setSetting).not.toHaveBeenCalled()
    expect(toast.current?.kind).toBe('error')
  })
})
