import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import { useToastStore } from '@/stores/toast'
import { DEFAULT_ROW_GAP } from '@/timeline/layout'
import { parseRowGap, ROW_GAPS, useTimelineLayoutStore } from './timelineLayout'

vi.mock('@/api/registry')

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(getSetting).mockResolvedValue(null)
  vi.mocked(setSetting).mockResolvedValue(undefined)
})

describe('parseRowGap', () => {
  it('offers gaps from 0 to 24px and defaults to the 8px the layout used', () => {
    expect(ROW_GAPS).toEqual([0, 4, 8, 12, 16, 24])
    expect(DEFAULT_ROW_GAP).toBe(8)
  })

  it.each([
    ['16', 16],
    ['0', 0],
    ['24', 24],
  ])('reads the saved JSON %j as %d', (raw, gap) => {
    expect(parseRowGap(raw)).toBe(gap)
  })

  it.each([null, '', 'abc', '5', '1000', '-4', '"16"', 'null', '{', '[16]'])('falls back to the default for %j', (raw) => {
    expect(parseRowGap(raw)).toBe(DEFAULT_ROW_GAP)
  })
})

describe('useTimelineLayoutStore', () => {
  it('starts at the default and reads the saved gap from app.db', async () => {
    vi.mocked(getSetting).mockResolvedValue('16')
    const store = useTimelineLayoutStore()
    expect(store.rowGap).toBe(8)
    await store.load()
    expect(getSetting).toHaveBeenCalledWith('timelineRowGap')
    expect(store.rowGap).toBe(16)
  })

  it('keeps a saved zero', async () => {
    vi.mocked(getSetting).mockResolvedValue('0')
    const store = useTimelineLayoutStore()
    await store.load()
    expect(store.rowGap).toBe(0)
  })

  it('stays at the default when the read fails or returns nothing', async () => {
    vi.mocked(getSetting).mockRejectedValue(new Error('ipc down'))
    const store = useTimelineLayoutStore()
    await store.load()
    expect(store.rowGap).toBe(8)
  })

  it('does not let a late read overwrite a gap the user has just chosen', async () => {
    let finish: (value: string) => void = () => {}
    vi.mocked(getSetting).mockReturnValue(new Promise((resolve) => (finish = resolve)))
    const store = useTimelineLayoutStore()
    const loading = store.load()
    await store.setRowGap(24)
    finish('4')
    await loading
    expect(store.rowGap).toBe(24)
  })

  it('applies and saves a chosen gap', async () => {
    const store = useTimelineLayoutStore()
    await store.setRowGap(24)
    expect(store.rowGap).toBe(24)
    expect(setSetting).toHaveBeenCalledWith('timelineRowGap', '24')
  })

  it('keeps the chosen gap and reports the failure when saving fails', async () => {
    vi.mocked(setSetting).mockRejectedValue(new Error('disk full'))
    const pushError = vi.spyOn(useToastStore(), 'pushError')
    const store = useTimelineLayoutStore()
    await store.setRowGap(12)
    expect(store.rowGap).toBe(12)
    expect(pushError).toHaveBeenCalledTimes(1)
  })
})
