import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import { DEFAULT_ROW_GAP } from '@/timeline/layout'

export const ROW_GAPS = [0, 4, 8, 12, 16, 24] as const

export type RowGap = (typeof ROW_GAPS)[number]

const KEY = 'novelink.timelineRowGap'

function isRowGap(value: number): value is RowGap {
  return (ROW_GAPS as readonly number[]).includes(value)
}

/** An empty or non-numeric saved value is NaN, so it never reads as the valid zero gap. */
function readSaved(): RowGap {
  const raw = localStorage.getItem(KEY)
  const value = raw === null || raw.trim() === '' ? NaN : Number(raw)
  return isRowGap(value) ? value : DEFAULT_ROW_GAP
}

/** Vertical space between timeline events, in px. Persisted like the interface scale. */
export const useTimelineLayoutStore = defineStore('timelineLayout', () => {
  const rowGap = ref<RowGap>(readSaved())

  watch(rowGap, (value) => localStorage.setItem(KEY, String(value)), { immediate: true })

  return { rowGap }
})
