import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it, vi } from 'vitest'
import { clearBackground, getBackground, setBackground } from '@/api/background'
import { useToastStore } from '@/stores/toast'
import { useBackgroundImageStore } from './backgroundImage'

vi.mock('@/api/background')

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  let n = 0
  URL.createObjectURL = vi.fn(() => `blob:${++n}`)
  URL.revokeObjectURL = vi.fn()
})

it('shows the chosen picture, lets go of the one before, and removes it', async () => {
  const store = useBackgroundImageStore()
  vi.mocked(getBackground).mockResolvedValue(new Blob(['x']))
  await store.choose('/a.png')
  expect(setBackground).toHaveBeenCalledWith('/a.png')
  await store.choose('/b.png')
  expect(store.url).toBe('blob:2')
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:1')
  vi.mocked(getBackground).mockResolvedValue(null)
  await store.remove()
  expect(clearBackground).toHaveBeenCalled()
  expect(store.url).toBeNull()
})

it('keeps the picture and tells why when the new one is refused', async () => {
  const store = useBackgroundImageStore()
  vi.mocked(getBackground).mockResolvedValue(new Blob(['x']))
  await store.load()
  vi.mocked(setBackground).mockRejectedValue({ code: 'invalid', message: '背景圖片只支援 PNG、JPEG 與 WebP' })
  await store.choose('/a.svg')
  expect(store.url).toBe('blob:1')
  expect(useToastStore().current?.text).toContain('只支援')
})
