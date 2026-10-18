import { defineStore } from 'pinia'
import { ref } from 'vue'
import { getSetting, setSetting } from '@/api/registry'
import { useToastStore } from '@/stores/toast'
import { BLOCK_PX, DEFAULT_ROW_GAP, LEGACY_PITCH_PX } from '@/timeline/layout'

/** Space between two stacked event blocks, in px. */
export const ROW_GAPS = [0, 4, 8, 12, 16, 24, 32] as const

export type RowGap = (typeof ROW_GAPS)[number]

/** Saved by builds that counted the gap from a 48px footprint. */
const LEGACY_KEY = 'timelineRowGap'
const LEGACY_GAPS = [0, 4, 8, 12, 16, 24] as const
const KEY = 'timelineRowGapV2'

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

/** Reads a value saved under the old key. Its pitch was the 48px footprint plus the gap. */
export function parseLegacyRowGap(raw: string | null): RowGap {
  try {
    const value: unknown = JSON.parse(raw ?? 'null')
    return LEGACY_GAPS.includes(value as (typeof LEGACY_GAPS)[number]) ? fromLegacyGap(value as number) : DEFAULT_ROW_GAP
  } catch {
    return DEFAULT_ROW_GAP
  }
}

/** Converts an old gap to the space between blocks that keeps the same pitch. */
export function fromLegacyGap(old: number): RowGap {
  const gap = Math.max(0, LEGACY_PITCH_PX + old - BLOCK_PX)
  return isRowGap(gap) ? gap : DEFAULT_ROW_GAP
}

/** Vertical space between timeline events, in px. Saved in app.db like the other global settings. */
export const useTimelineLayoutStore = defineStore('timelineLayout', () => {
  const toast = useToastStore()
  const rowGap = ref<RowGap>(DEFAULT_ROW_GAP)
  let chosen = false

  /** A read that finishes after the user chose a gap leaves that gap in place. Old keys are read, never rewritten. */
  async function load() {
    let saved: RowGap = DEFAULT_ROW_GAP
    try {
      const current = await getSetting(KEY)
      saved = current !== null ? parseRowGap(current) : parseLegacyRowGap(await getSetting(LEGACY_KEY))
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
