import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { getSetting, setSetting } from '@/api/registry'
import { useToastStore } from '@/stores/toast'
import { DEFAULT_ROW_PITCH, RANGE_BLOCK_PX } from '@/timeline/layout'

export const MIN_ROW_GAP = 0
export const MAX_ROW_GAP = 16
/** The default gap, 10px: a 38px pitch. */
export const DEFAULT_ROW_GAP = DEFAULT_ROW_PITCH - RANGE_BLOCK_PX

export const MIN_FOLD_UNITS = 0
export const MAX_FOLD_UNITS = 100
export const DEFAULT_FOLD_UNITS = 3
const FOLD_KEY = 'timelineFoldUnitsV1'
/** Units past each side of the view whose events a lane makes room for. */
export const DEFAULT_HEIGHT_UNITS = 1
const HEIGHT_KEY = 'timelineHeightUnitsV1'

export function isFoldUnits(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= MIN_FOLD_UNITS && value <= MAX_FOLD_UNITS
}

const KEY = 'timelineRowGapV4'
/** Saved by the builds before this one as a row pitch. */
const PITCH_KEY = 'timelineRowPitchV3'
/** Saved by the builds before that. Their rows were a 48px footprint plus the saved gap. */
const GAP_KEY = 'timelineRowGapV2'
const LEGACY_KEY = 'timelineRowGap'
const GAP_OPTIONS_V2 = [0, 4, 8, 12, 16, 24, 32] as const
const GAP_OPTIONS_LEGACY = [0, 4, 8, 12, 16, 24] as const
const OLD_ROW_PX = 48

export function isRowGap(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= MIN_ROW_GAP && value <= MAX_ROW_GAP
}

/** Saved values are JSON text. Anything that is not a whole gap in range reads as the default. */
export function parseRowGap(raw: string | null): number {
  try {
    const value: unknown = JSON.parse(raw ?? 'null')
    // A gap saved when the range went higher keeps as much of its spacing as the range allows.
    return typeof value === 'number' && Number.isInteger(value) && value >= MIN_ROW_GAP ? Math.min(value, MAX_ROW_GAP) : DEFAULT_ROW_GAP
  } catch {
    return DEFAULT_ROW_GAP
  }
}

/** Turns a saved row pitch into the gap it stood for. */
export function gapFromPitch(pitch: number): number {
  return Math.min(MAX_ROW_GAP, Math.max(MIN_ROW_GAP, pitch - RANGE_BLOCK_PX))
}

/** Reads a pitch saved under the V3 key. */
function parsePitch(raw: string): number {
  try {
    const value: unknown = JSON.parse(raw)
    return typeof value === 'number' ? gapFromPitch(value) : DEFAULT_ROW_GAP
  } catch {
    return DEFAULT_ROW_GAP
  }
}

/** Reads a gap saved under an old key. Only its option values count, and each keeps the row pitch it had. */
export function parseOldGap(raw: string | null, options: readonly number[]): number {
  try {
    const value: unknown = JSON.parse(raw ?? 'null')
    return typeof value === 'number' && options.includes(value) ? fromOldGap(value) : DEFAULT_ROW_GAP
  } catch {
    return DEFAULT_ROW_GAP
  }
}

/** Converts an old gap to the row gap it stood for: the 48px row plus the gap, less the range row. */
export function fromOldGap(gap: number): number {
  return gapFromPitch(OLD_ROW_PX + gap)
}

/** Vertical space between stacked timeline rows, in px. Saved in app.db like the other global settings. */
export const useTimelineLayoutStore = defineStore('timelineLayout', () => {
  const toast = useToastStore()
  const rowGap = ref(DEFAULT_ROW_GAP)
  const rowPitch = computed(() => RANGE_BLOCK_PX + rowGap.value)
  /** How many axis units past one screen on each side a lane may sit without events before it folds itself. */
  const foldUnits = ref(DEFAULT_FOLD_UNITS)
  /** How many axis units past each side of the view a lane counts when it sizes itself to its events. */
  const heightUnits = ref(DEFAULT_HEIGHT_UNITS)
  let chosen = false
  let foldChosen = false
  let heightChosen = false

  /** Reads the newest key that is saved. A read that finishes after the user chose a gap leaves that gap in place. Old keys are read, never rewritten. */
  async function load() {
    let saved = DEFAULT_ROW_GAP
    try {
      const current = await getSetting(KEY)
      const pitch = current === null ? await getSetting(PITCH_KEY) : null
      const gap = current === null && pitch === null ? await getSetting(GAP_KEY) : null
      if (current !== null) saved = parseRowGap(current)
      else if (pitch !== null) saved = parsePitch(pitch)
      else if (gap !== null) saved = parseOldGap(gap, GAP_OPTIONS_V2)
      else saved = parseOldGap(await getSetting(LEGACY_KEY), GAP_OPTIONS_LEGACY)
    } catch {
      saved = DEFAULT_ROW_GAP
    }
    if (!chosen) rowGap.value = saved
    try {
      const raw = await getSetting(FOLD_KEY)
      const units: unknown = raw === null ? null : JSON.parse(raw)
      if (!foldChosen && isFoldUnits(units)) foldUnits.value = units
    } catch {
      // keeps the default
    }
    try {
      const raw = await getSetting(HEIGHT_KEY)
      const units: unknown = raw === null ? null : JSON.parse(raw)
      if (!heightChosen && isFoldUnits(units)) heightUnits.value = units
    } catch {
      // keeps the default
    }
  }

  async function setHeightUnits(value: number) {
    heightChosen = true
    heightUnits.value = value
    try {
      await setSetting(HEIGHT_KEY, JSON.stringify(value))
    } catch (error) {
      toast.pushError(error)
    }
  }

  async function setFoldUnits(value: number) {
    foldChosen = true
    foldUnits.value = value
    try {
      await setSetting(FOLD_KEY, JSON.stringify(value))
    } catch (error) {
      toast.pushError(error)
    }
  }

  async function setRowGap(value: number) {
    chosen = true
    rowGap.value = value
    try {
      await setSetting(KEY, JSON.stringify(value))
    } catch (error) {
      toast.pushError(error)
    }
  }

  void load()

  return { rowGap, rowPitch, foldUnits, heightUnits, load, setRowGap, setFoldUnits, setHeightUnits }
})
