import { defineStore } from 'pinia'
import { ref } from 'vue'
import { getSetting, setSetting } from '@/api/registry'
import { useToastStore } from '@/stores/toast'
import { DEFAULT_ROW_GAP } from '@/timeline/layout'

export const ROW_GAPS = [0, 4, 8, 12, 16, 24] as const

export type RowGap = (typeof ROW_GAPS)[number]

const KEY = 'timelineRowGap'

function isRowGap(value: unknown): value is RowGap {
  return typeof value === 'number' && (ROW_GAPS as readonly number[]).includes(value)
}

/** Saved values are JSON text. Anything that is not a known gap reads as the default. */
export function parseRowGap(raw: string | null): RowGap {
  try {
    const value: unknown = JSON.parse(raw ?? 'null')
    return isRowGap(value) ? value : DEFAULT_ROW_GAP
  } catch {
    return DEFAULT_ROW_GAP
  }
}

/** Vertical space between timeline events, in px. Saved in app.db like the other global settings. */
export const useTimelineLayoutStore = defineStore('timelineLayout', () => {
  const toast = useToastStore()
  const rowGap = ref<RowGap>(DEFAULT_ROW_GAP)
  let chosen = false

  /** A read that finishes after the user chose a gap leaves that gap in place. */
  async function load() {
    let saved: RowGap = DEFAULT_ROW_GAP
    try {
      saved = parseRowGap(await getSetting(KEY))
    } catch {
      saved = DEFAULT_ROW_GAP
    }
    if (!chosen) rowGap.value = saved
  }

  async function setRowGap(value: RowGap) {
    chosen = true
    rowGap.value = value
    try {
      await setSetting(KEY, JSON.stringify(value))
    } catch (error) {
      toast.pushError(error)
    }
  }

  void load()

  return { rowGap, load, setRowGap }
})
