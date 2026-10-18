import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import { DATE_FORMATS, useDateFormatStore } from './dateFormat'

vi.mock('@/api/registry')

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(setSetting).mockResolvedValue(undefined)
})

describe('date format store', () => {
  it('defaults to yyyy/MM/dd', async () => {
    vi.mocked(getSetting).mockResolvedValue(null)
    const store = useDateFormatStore()
    await store.load()
    expect(store.format).toBe('yyyy/MM/dd')
  })

  it('reads a stored known format and ignores an unknown one', async () => {
    vi.mocked(getSetting).mockResolvedValue('"dd/MM/yyyy"')
    const store = useDateFormatStore()
    await store.load()
    expect(store.format).toBe('dd/MM/yyyy')
    vi.mocked(getSetting).mockResolvedValue('"nope"')
    await store.load()
    expect(store.format).toBe('yyyy/MM/dd')
  })

  it('offers four formats and saves the chosen one', async () => {
    expect(DATE_FORMATS).toHaveLength(4)
    const store = useDateFormatStore()
    await store.setFormat('MM/dd/yyyy')
    expect(setSetting).toHaveBeenCalledWith('dateFormat', '"MM/dd/yyyy"')
  })
})
