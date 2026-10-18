import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import { useToastStore } from '@/stores/toast'
import { BLOCK_PX, DEFAULT_ROW_GAP } from '@/timeline/layout'
import { fromLegacyGap, parseLegacyRowGap, parseRowGap, ROW_GAPS, useTimelineLayoutStore } from './timelineLayout'

vi.mock('@/api/registry')

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(getSetting).mockResolvedValue(null)
  vi.mocked(setSetting).mockResolvedValue(undefined)
})

describe('row gap options', () => {
  it('offers space between blocks from 0 to 32px and defaults to the 8px the layout used', () => {
    expect(ROW_GAPS).toEqual([0, 4, 8, 12, 16, 24, 32])
    expect(DEFAULT_ROW_GAP).toBe(8)
  })

  it.each([
    ['16', 16],
    ['0', 0],
    ['32', 32],
  ])('reads the saved JSON %j as %d', (raw, gap) => {
    expect(parseRowGap(raw)).toBe(gap)
  })

  it.each([null, '', 'abc', '5', '1000', '-4', '"16"', 'null', '{', '[16]'])('falls back to the default for %j', (raw) => {
    expect(parseRowGap(raw)).toBe(DEFAULT_ROW_GAP)
  })
})

describe('legacy row gap migration', () => {
  it('reads the old pitch values 0..24 as the same space between blocks', () => {
    expect(fromLegacyGap(0)).toBe(0)
    expect(fromLegacyGap(8)).toBe(8)
    expect(fromLegacyGap(24)).toBe(24)
  })

  it('converts the old gap to the new space: max(0, 48 + old - block height)', () => {
    expect(fromLegacyGap(4)).toBe(Math.max(0, 48 + 4 - BLOCK_PX))
  })

  it('reads only the old option values and falls back for anything else', () => {
    expect(parseLegacyRowGap('16')).toBe(16)
    expect(parseLegacyRowGap('32')).toBe(DEFAULT_ROW_GAP)
    expect(parseLegacyRowGap('abc')).toBe(DEFAULT_ROW_GAP)
    expect(parseLegacyRowGap(null)).toBe(DEFAULT_ROW_GAP)
  })
})

describe('useTimelineLayoutStore', () => {
  it('starts at the default and reads the saved gap from app.db', async () => {
    vi.mocked(getSetting).mockResolvedValue('16')
    const store = useTimelineLayoutStore()
    expect(store.rowGap).toBe(8)
    await store.load()
    expect(getSetting).toHaveBeenCalledWith('timelineRowGapV2')
    expect(store.rowGap).toBe(16)
  })

  it('keeps a saved zero', async () => {
    vi.mocked(getSetting).mockResolvedValue('0')
    const store = useTimelineLayoutStore()
    await store.load()
    expect(store.rowGap).toBe(0)
  })

  it('reads the old key when the new key is missing, and does not write it back', async () => {
    vi.mocked(getSetting).mockImplementation(async (key) => (key === 'timelineRowGap' ? '12' : null))
    const store = useTimelineLayoutStore()
    await store.load()
    expect(store.rowGap).toBe(fromLegacyGap(12))
    expect(getSetting).toHaveBeenCalledWith('timelineRowGap')
    expect(setSetting).not.toHaveBeenCalled()
  })

  it('prefers the new key over the old one', async () => {
    vi.mocked(getSetting).mockImplementation(async (key) => (key === 'timelineRowGap' ? '12' : '4'))
    const store = useTimelineLayoutStore()
    await store.load()
    expect(store.rowGap).toBe(4)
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

  it('applies and saves a chosen gap under the new key', async () => {
    const store = useTimelineLayoutStore()
    await store.setRowGap(24)
    expect(store.rowGap).toBe(24)
    expect(setSetting).toHaveBeenCalledWith('timelineRowGapV2', '24')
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
