import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import { useToastStore } from '@/stores/toast'
import { DEFAULT_ROW_PITCH } from '@/timeline/layout'
import { fromOldGap, parseOldGap, parseRowPitch, ROW_PITCHES, useTimelineLayoutStore } from './timelineLayout'

vi.mock('@/api/registry')

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(getSetting).mockResolvedValue(null)
  vi.mocked(setSetting).mockResolvedValue(undefined)
})

describe('row pitch options', () => {
  it('offers a 2px gap on range rows as the tightest rows, then the 48 to 80px pitches, with the 56px default', () => {
    expect(ROW_PITCHES).toEqual([30, 48, 52, 56, 60, 64, 72, 80])
    expect(DEFAULT_ROW_PITCH).toBe(56)
  })

  it.each([
    ['56', 56],
    ['80', 80],
  ])('reads the saved JSON %j as %d', (raw, pitch) => {
    expect(parseRowPitch(raw)).toBe(pitch)
  })

  it('migrates a saved 0, the old tightest option, to the new 2px option', () => {
    expect(parseRowPitch('0')).toBe(30)
  })

  it.each([null, '', 'abc', '5', '1000', '-4', '"56"', 'null', '{', '[56]'])('falls back to the default for %j', (raw) => {
    expect(parseRowPitch(raw)).toBe(DEFAULT_ROW_PITCH)
  })
})

describe('old gap migration', () => {
  it('keeps every old gap at the row pitch it stood for: the 48px row plus the gap', () => {
    expect(fromOldGap(0)).toBe(48)
    expect(fromOldGap(8)).toBe(56)
    expect(fromOldGap(32)).toBe(80)
  })

  it('converts each saved value of the v2 key, so no user loses the spacing they chose', () => {
    const v2 = [0, 4, 8, 12, 16, 24, 32]
    expect(v2.map((gap) => parseOldGap(String(gap), v2))).toEqual([48, 52, 56, 60, 64, 72, 80])
  })

  it('reads only the option values of each old key and falls back for anything else', () => {
    const legacy = [0, 4, 8, 12, 16, 24]
    expect(parseOldGap('16', legacy)).toBe(64)
    expect(parseOldGap('32', legacy)).toBe(DEFAULT_ROW_PITCH)
    expect(parseOldGap('abc', legacy)).toBe(DEFAULT_ROW_PITCH)
    expect(parseOldGap(null, legacy)).toBe(DEFAULT_ROW_PITCH)
  })
})

describe('useTimelineLayoutStore', () => {
  it('starts at the default and reads the saved pitch from app.db', async () => {
    vi.mocked(getSetting).mockResolvedValue('64')
    const store = useTimelineLayoutStore()
    expect(store.rowPitch).toBe(56)
    await store.load()
    expect(getSetting).toHaveBeenCalledWith('timelineRowPitchV3')
    expect(store.rowPitch).toBe(64)
  })

  it('migrates a saved zero to the 2px option when loaded', async () => {
    vi.mocked(getSetting).mockResolvedValue('0')
    const store = useTimelineLayoutStore()
    await store.load()
    expect(store.rowPitch).toBe(30)
  })

  it('converts the v2 gap when the new key is missing, and does not write it back', async () => {
    vi.mocked(getSetting).mockImplementation(async (key) => (key === 'timelineRowGapV2' ? '0' : null))
    const store = useTimelineLayoutStore()
    await store.load()
    expect(store.rowPitch).toBe(48)
    expect(getSetting).toHaveBeenCalledWith('timelineRowGapV2')
    expect(setSetting).not.toHaveBeenCalled()
  })

  it('converts the legacy gap when both newer keys are missing', async () => {
    vi.mocked(getSetting).mockImplementation(async (key) => (key === 'timelineRowGap' ? '12' : null))
    const store = useTimelineLayoutStore()
    await store.load()
    expect(store.rowPitch).toBe(60)
    expect(getSetting).toHaveBeenCalledWith('timelineRowGap')
  })

  it('prefers the new key, then the v2 key, over the legacy one', async () => {
    vi.mocked(getSetting).mockImplementation(async (key) => (key === 'timelineRowGap' ? '12' : key === 'timelineRowGapV2' ? '4' : '72'))
    const store = useTimelineLayoutStore()
    await store.load()
    expect(store.rowPitch).toBe(72)
    vi.mocked(getSetting).mockImplementation(async (key) => (key === 'timelineRowGap' ? '12' : key === 'timelineRowGapV2' ? '4' : null))
    await store.load()
    expect(store.rowPitch).toBe(52)
  })

  it('stays at the default when the read fails or returns nothing', async () => {
    vi.mocked(getSetting).mockRejectedValue(new Error('ipc down'))
    const store = useTimelineLayoutStore()
    await store.load()
    expect(store.rowPitch).toBe(56)
  })

  it('does not let a late read overwrite a pitch the user has just chosen', async () => {
    let finish: (value: string) => void = () => {}
    vi.mocked(getSetting).mockReturnValue(new Promise((resolve) => (finish = resolve)))
    const store = useTimelineLayoutStore()
    const loading = store.load()
    await store.setRowPitch(72)
    finish('48')
    await loading
    expect(store.rowPitch).toBe(72)
  })

  it('applies and saves a chosen pitch under the new key', async () => {
    const store = useTimelineLayoutStore()
    await store.setRowPitch(72)
    expect(store.rowPitch).toBe(72)
    expect(setSetting).toHaveBeenCalledWith('timelineRowPitchV3', '72')
  })

  it('keeps the chosen pitch and reports the failure when saving fails', async () => {
    vi.mocked(setSetting).mockRejectedValue(new Error('disk full'))
    const pushError = vi.spyOn(useToastStore(), 'pushError')
    const store = useTimelineLayoutStore()
    await store.setRowPitch(48)
    expect(store.rowPitch).toBe(48)
    expect(pushError).toHaveBeenCalledTimes(1)
  })
})
