import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { DEFAULT_ROW_GAP } from '@/timeline/layout'
import { ROW_GAPS, useTimelineLayoutStore } from './timelineLayout'

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
})

it('offers gaps from 0 to 24px and defaults to the 8px the layout used', () => {
  expect(ROW_GAPS).toEqual([0, 4, 8, 12, 16, 24])
  expect(DEFAULT_ROW_GAP).toBe(8)
  expect(useTimelineLayoutStore().rowGap).toBe(8)
})

it('restores a saved gap', () => {
  localStorage.setItem('novelink.timelineRowGap', '16')
  expect(useTimelineLayoutStore().rowGap).toBe(16)
})

it('keeps a saved zero, which is a valid gap', () => {
  localStorage.setItem('novelink.timelineRowGap', '0')
  expect(useTimelineLayoutStore().rowGap).toBe(0)
})

it.each(['', 'abc', '5', '1000', '-4'])('falls back to the default for the bad saved value %j', (raw) => {
  localStorage.setItem('novelink.timelineRowGap', raw)
  expect(useTimelineLayoutStore().rowGap).toBe(8)
})

it('falls back to the default when nothing is saved', () => {
  expect(useTimelineLayoutStore().rowGap).toBe(8)
})

it('persists every change', async () => {
  const store = useTimelineLayoutStore()
  store.rowGap = 24
  await nextTick()
  expect(localStorage.getItem('novelink.timelineRowGap')).toBe('24')
})
