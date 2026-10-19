import { defineStore } from 'pinia'
import { ref } from 'vue'
import { getSetting, setSetting } from '@/api/registry'
import { useToastStore } from '@/stores/toast'
import { DEFAULT_ROW_PITCH, RANGE_BLOCK_PX } from '@/timeline/layout'

/**
 * Distance between the starts of two stacked rows, in px. A row never pitches closer than its content. The first option
 * is the range row height plus a 2px gap, the tightest spacing a range row shows.
 */
export const ROW_PITCHES = [RANGE_BLOCK_PX + 2, 48, 52, 56, 60, 64, 72, 80] as const

export type RowPitch = (typeof ROW_PITCHES)[number]

const KEY = 'timelineRowPitchV3'
/** Saved by the builds before this one. Their rows were a 48px footprint plus the saved gap. */
const GAP_KEY = 'timelineRowGapV2'
const LEGACY_KEY = 'timelineRowGap'
const GAP_OPTIONS_V2 = [0, 4, 8, 12, 16, 24, 32] as const
const GAP_OPTIONS_LEGACY = [0, 4, 8, 12, 16, 24] as const
const OLD_ROW_PX = 48

function isRowPitch(value: unknown): value is RowPitch {
  return typeof value === 'number' && (ROW_PITCHES as readonly number[]).includes(value)
}

/** Saved values are JSON text. Anything that is not a known pitch reads as the default. A saved 0 is the old tightest option. */
export function parseRowPitch(raw: string | null): RowPitch {
  try {
    const value: unknown = JSON.parse(raw ?? 'null')
    if (value === 0) return ROW_PITCHES[0]
    return isRowPitch(value) ? value : DEFAULT_ROW_PITCH
  } catch {
    return DEFAULT_ROW_PITCH
  }
}

/** Reads a gap saved under an old key. Only its option values count, and each keeps the row pitch it had. */
export function parseOldGap(raw: string | null, options: readonly number[]): RowPitch {
  try {
    const value: unknown = JSON.parse(raw ?? 'null')
    return typeof value === 'number' && options.includes(value) ? fromOldGap(value) : DEFAULT_ROW_PITCH
  } catch {
    return DEFAULT_ROW_PITCH
  }
}

/** Converts an old gap to the row pitch it stood for: the 48px row plus the gap. */
export function fromOldGap(gap: number): RowPitch {
  const pitch = OLD_ROW_PX + gap
  return isRowPitch(pitch) ? pitch : DEFAULT_ROW_PITCH
}

/** Vertical space between stacked timeline rows, in px. Saved in app.db like the other global settings. */
export const useTimelineLayoutStore = defineStore('timelineLayout', () => {
  const toast = useToastStore()
  const rowPitch = ref<RowPitch>(DEFAULT_ROW_PITCH)
  let chosen = false

  /** A read that finishes after the user chose a pitch leaves that pitch in place. Old keys are read, never rewritten. */
  async function load() {
    let saved: RowPitch = DEFAULT_ROW_PITCH
    try {
      const current = await getSetting(KEY)
      if (current !== null) saved = parseRowPitch(current)
      else {
        const gap = await getSetting(GAP_KEY)
        saved = gap !== null ? parseOldGap(gap, GAP_OPTIONS_V2) : parseOldGap(await getSetting(LEGACY_KEY), GAP_OPTIONS_LEGACY)
      }
    } catch {
      saved = DEFAULT_ROW_PITCH
    }
    if (!chosen) rowPitch.value = saved
  }

  async function setRowPitch(value: RowPitch) {
    chosen = true
    rowPitch.value = value
    try {
      await setSetting(KEY, JSON.stringify(value))
    } catch (error) {
      toast.pushError(error)
    }
  }

  void load()

  return { rowPitch, load, setRowPitch }
})
