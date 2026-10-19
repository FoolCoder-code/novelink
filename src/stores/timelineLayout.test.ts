import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import { useToastStore } from '@/stores/toast'
import { DEFAULT_ROW_PITCH } from '@/timeline/layout'
import { fromOldGap, gapFromPitch, isRowGap, parseOldGap, parseRowGap, useTimelineLayoutStore } from './timelineLayout'

vi.mock('@/api/registry')

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(getSetting).mockResolvedValue(null)
  vi.mocked(setSetting).mockResolvedValue(undefined)
})

describe('row gap values', () => {
  it.each([0, 28, 64])('accepts the whole number %d', (value) => {
    expect(isRowGap(value)).toBe(true)
  })

  it.each([-1, 65, 2.5, NaN, '28', null])('rejects %j', (value) => {
    expect(isRowGap(value)).toBe(false)
  })

  it.each([
    ['0', 0],
    ['40', 40],
  ])('reads the saved JSON %j as %d', (raw, gap) => {
    expect(parseRowGap(raw)).toBe(gap)
  })

  it.each([null, '', 'abc', '-1', '65', '2.5', '"28"', 'null', '{'])('falls back to the 28px default for %j', (raw) => {
    expect(parseRowGap(raw)).toBe(28)
  })
})

describe('migration from the saved pitch', () => {
  it('turns a saved pitch into the gap it stood for: the pitch less the range row, clamped to 0 to 64', () => {
    expect(gapFromPitch(30)).toBe(2)
    expect(gapFromPitch(56)).toBe(28)
    expect(gapFromPitch(0)).toBe(0)
    expect(gapFromPitch(80)).toBe(52)
    expect(gapFromPitch(200)).toBe(64)
  })
})

describe('old gap migration', () => {
  it('keeps every old gap at the row pitch it stood for: the 48px row plus the gap', () => {
    expect(fromOldGap(0)).toBe(20)
    expect(fromOldGap(8)).toBe(28)
    expect(fromOldGap(32)).toBe(52)
  })

  it('converts each saved value of the v2 key, so no user loses the spacing they chose', () => {
    const v2 = [0, 4, 8, 12, 16, 24, 32]
    expect(v2.map((gap) => parseOldGap(String(gap), v2))).toEqual([20, 24, 28, 32, 36, 44, 52])
  })

  it('reads only the option values of each old key and falls back for anything else', () => {
    const legacy = [0, 4, 8, 12, 16, 24]
    expect(parseOldGap('16', legacy)).toBe(36)
    expect(parseOldGap('32', legacy)).toBe(28)
    expect(parseOldGap('abc', legacy)).toBe(28)
    expect(parseOldGap(null, legacy)).toBe(28)
  })
})

describe('useTimelineLayoutStore', () => {
  it('starts at the 28px gap, which is the 56px pitch, and reads the saved gap from app.db', async () => {
    vi.mocked(getSetting).mockResolvedValue('40')
    const store = useTimelineLayoutStore()
    expect(store.rowGap).toBe(28)
    expect(store.rowPitch).toBe(DEFAULT_ROW_PITCH)
    await store.load()
    expect(getSetting).toHaveBeenCalledWith('timelineRowGapV4')
    expect(store.rowGap).toBe(40)
    expect(store.rowPitch).toBe(68)
  })

  it('migrates the saved V3 pitch when the new key is missing, and does not write it back', async () => {
    vi.mocked(getSetting).mockImplementation(async (key) => (key === 'timelineRowPitchV3' ? '30' : null))
    const store = useTimelineLayoutStore()
    await store.load()
    expect(getSetting).toHaveBeenCalledWith('timelineRowPitchV3')
    expect(store.rowGap).toBe(2)
    expect(setSetting).not.toHaveBeenCalled()
  })

  it('migrates a saved zero pitch to a zero gap when loaded', async () => {
    vi.mocked(getSetting).mockImplementation(async (key) => (key === 'timelineRowPitchV3' ? '0' : null))
    const store = useTimelineLayoutStore()
    await store.load()
    expect(store.rowGap).toBe(0)
  })

  it('converts the v2 gap when the newer keys are missing, and does not write it back', async () => {
    vi.mocked(getSetting).mockImplementation(async (key) => (key === 'timelineRowGapV2' ? '0' : null))
    const store = useTimelineLayoutStore()
    await store.load()
    expect(store.rowGap).toBe(20)
    expect(getSetting).toHaveBeenCalledWith('timelineRowGapV2')
    expect(setSetting).not.toHaveBeenCalled()
  })

  it('converts the legacy gap when all newer keys are missing', async () => {
    vi.mocked(getSetting).mockImplementation(async (key) => (key === 'timelineRowGap' ? '12' : null))
    const store = useTimelineLayoutStore()
    await store.load()
    expect(store.rowGap).toBe(32)
    expect(getSetting).toHaveBeenCalledWith('timelineRowGap')
  })

  it('prefers the new key, then the V3 key, then the v2 key, over the legacy one', async () => {
    const saved: Record<string, string> = { timelineRowGapV4: '40', timelineRowPitchV3: '72', timelineRowGapV2: '4', timelineRowGap: '12' }
    vi.mocked(getSetting).mockImplementation(async (key) => saved[key] ?? null)
    const store = useTimelineLayoutStore()
    await store.load()
    expect(store.rowGap).toBe(40)
    delete saved.timelineRowGapV4
    await store.load()
    expect(store.rowGap).toBe(44)
    delete saved.timelineRowPitchV3
    await store.load()
    expect(store.rowGap).toBe(24)
  })

  it('stays at the default when the read fails or returns nothing', async () => {
    vi.mocked(getSetting).mockRejectedValue(new Error('ipc down'))
    const store = useTimelineLayoutStore()
    await store.load()
    expect(store.rowGap).toBe(28)
  })

  it('does not let a late read overwrite a gap the user has just chosen', async () => {
    let finish: (value: string) => void = () => {}
    vi.mocked(getSetting).mockReturnValue(new Promise((resolve) => (finish = resolve)))
    const store = useTimelineLayoutStore()
    const loading = store.load()
    await store.setRowGap(40)
    finish('2')
    await loading
    expect(store.rowGap).toBe(40)
  })

  it('applies and saves a chosen gap under the new key', async () => {
    const store = useTimelineLayoutStore()
    await store.setRowGap(40)
    expect(store.rowGap).toBe(40)
    expect(store.rowPitch).toBe(68)
    expect(setSetting).toHaveBeenCalledWith('timelineRowGapV4', '40')
  })

  it('keeps the chosen gap and reports the failure when saving fails', async () => {
    vi.mocked(setSetting).mockRejectedValue(new Error('disk full'))
    const pushError = vi.spyOn(useToastStore(), 'pushError')
    const store = useTimelineLayoutStore()
    await store.setRowGap(16)
    expect(store.rowGap).toBe(16)
    expect(pushError).toHaveBeenCalledTimes(1)
  })
})
