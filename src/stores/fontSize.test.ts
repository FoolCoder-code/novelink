import { createPinia, setActivePinia } from 'pinia'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { beforeEach, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { FONT_SCALES, scaleOf, useFontSizeStore } from './fontSize'

const setZoom = vi.fn(async (_scale: number) => {})
vi.mock('@tauri-apps/api/webview', () => ({ getCurrentWebview: vi.fn() }))

beforeEach(() => {
  localStorage.clear()
  setZoom.mockClear()
  vi.mocked(getCurrentWebview).mockReturnValue({ setZoom } as unknown as ReturnType<typeof getCurrentWebview>)
  setActivePinia(createPinia())
})

it('defaults to 100%', () => {
  expect(useFontSizeStore().choice).toBe('default')
  expect(setZoom).toHaveBeenLastCalledWith(1)
  expect(localStorage.getItem('novelink.fontScale')).toBe('default')
})

it('has five steps from 90% to 150%', () => {
  expect(FONT_SCALES.map((step) => step.scale)).toEqual([0.9, 1, 1.125, 1.25, 1.5])
  expect(scaleOf('extraLarge')).toBe(1.5)
})

it('zooms the window to the saved step as soon as the store is created', () => {
  localStorage.setItem('novelink.fontScale', 'large')
  useFontSizeStore()
  expect(setZoom).toHaveBeenLastCalledWith(1.25)
})

it('falls back to the default when the saved value is unknown', () => {
  localStorage.setItem('novelink.fontScale', '2x')
  expect(useFontSizeStore().choice).toBe('default')
  expect(setZoom).toHaveBeenLastCalledWith(1)
})

it('persists and applies every change', async () => {
  useFontSizeStore().choice = 'small'
  await nextTick()
  expect(setZoom).toHaveBeenLastCalledWith(0.9)
  expect(localStorage.getItem('novelink.fontScale')).toBe('small')
})

it('keeps the choice in a plain browser, which has no window to zoom', () => {
  vi.mocked(getCurrentWebview).mockImplementation(() => {
    throw new TypeError('no window')
  })
  localStorage.setItem('novelink.fontScale', 'large')
  expect(useFontSizeStore().choice).toBe('large')
})
