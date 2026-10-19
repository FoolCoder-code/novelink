import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import { useToastStore } from '@/stores/toast'
import { parseSyncPref, syncKey, useTimelineSyncStore } from './timelineSync'

vi.mock('@/api/registry')

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(getSetting).mockResolvedValue(null)
  vi.mocked(setSetting).mockResolvedValue(undefined)
})

describe('parseSyncPref', () => {
  it.each([
    ['true', true],
    ['false', false],
  ])('reads the saved JSON %j as %s', (raw, value) => {
    expect(parseSyncPref(raw)).toBe(value)
  })

  it.each([null, undefined, '', '1', '"false"', 'null', '{'])('defaults to on for %j', (raw) => {
    expect(parseSyncPref(raw)).toBe(true)
  })
})

describe('useTimelineSyncStore', () => {
  it('is on by default', () => {
    expect(useTimelineSyncStore().enabledFor('p1')).toBe(true)
  })

  it('loads the saved value for its project only', async () => {
    vi.mocked(getSetting).mockResolvedValueOnce('false')
    const store = useTimelineSyncStore()
    await store.load('p1')
    expect(getSetting).toHaveBeenCalledWith(syncKey('p1'))
    expect(store.enabledFor('p1')).toBe(false)
    expect(store.enabledFor('p2')).toBe(true)
  })

  it('shows the new value at once and saves it per project', async () => {
    const store = useTimelineSyncStore()
    await store.set('p1', false)
    expect(store.enabledFor('p1')).toBe(false)
    expect(setSetting).toHaveBeenCalledWith(syncKey('p1'), 'false')
  })

  it('keeps the new value and shows the error when the save fails', async () => {
    vi.mocked(setSetting).mockRejectedValueOnce(new Error('disk'))
    const store = useTimelineSyncStore()
    const toast = useToastStore()
    const push = vi.spyOn(toast, 'pushError')
    await store.set('p1', false)
    expect(store.enabledFor('p1')).toBe(false)
    expect(push).toHaveBeenCalled()
  })
})
