import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { getSetting, setSetting } from '@/api/registry'
import { useToastStore } from '@/stores/toast'
import { DEFAULT_ROW_PITCH, DEFAULT_STYLE, RANGE_BLOCK_PX, type Crowding, type EventDesign, type Grouping, type LayoutStyle } from '@/timeline/layout'

export const MIN_ROW_GAP = 0
export const MAX_ROW_GAP = 16
/** The default gap, 10px: a 38px pitch. */
export const DEFAULT_ROW_GAP = DEFAULT_ROW_PITCH - RANGE_BLOCK_PX

export const MIN_LANE_UNITS = 0
export const MAX_LANE_UNITS = 100
/** Units past each side of the view that a lane looks at: it folds without events there, and makes room for those it has. */
export const DEFAULT_LANE_UNITS = 1
// The fold and height counts of earlier builds measured other ranges, so they are not read.
const LANE_KEY = 'timelineLaneUnitsV1'
const DESIGN_KEY = 'timelineEventDesignV1'
const CROWDING_KEY = 'timelineCrowdingV1'
const GROUPING_KEY = 'timelineGroupingV1'
export const GROUPINGS: readonly Grouping[] = ['beam', 'chip', 'off']
const CORE_FILL_KEY = 'timelineCoreFillV1'
const DEEP_TINT_KEY = 'timelineDeepTintV1'
/**
 * How a range core too short for its name is drawn. `ends`: its accent ends on the tint, with no outline. `solid`:
 * a solid accent bar. `outline`: the same framed box as a wide bar, solid only once thinner than 5px.
 */
export type CoreFill = 'ends' | 'solid' | 'outline'
export const CORE_FILLS: readonly CoreFill[] = ['ends', 'solid', 'outline']
export const EVENT_DESIGNS: readonly EventDesign[] = ['core', 'triangle', 'card']
const LINK_BY_NAME_KEY = 'timelineLinkByNameV1'
/** Where a link at an end with a name beside it goes. `gap`: the name moves aside and the link turns before it. `behind`: the name stays and the link runs under it. */
export type LinkByName = 'gap' | 'behind'
export const LINK_BY_NAMES: readonly LinkByName[] = ['gap', 'behind']
export const CROWDINGS: readonly Crowding[] = ['stack', 'time']

export function isLaneUnits(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= MIN_LANE_UNITS && value <= MAX_LANE_UNITS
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
  /** How many axis units past each side of the view a lane looks at, for folding and for its height. */
  const laneUnits = ref(DEFAULT_LANE_UNITS)
  /** How events look, and how a crowded lane packs. See `LayoutStyle`. */
  const eventDesign = ref<EventDesign>(DEFAULT_STYLE.design)
  const crowding = ref<Crowding>(DEFAULT_STYLE.crowding)
  /** How runs of short events merge. See `Grouping`. */
  const grouping = ref<Grouping>(DEFAULT_STYLE.grouping)
  /** How a short range core is drawn, and whether every range core has the deeper tint. Drawing only, not layout. */
  const coreFill = ref<CoreFill>('ends')
  const deepTint = ref(false)
  const linkByName = ref<LinkByName>('gap')
  const style = computed<LayoutStyle>(() => ({ design: eventDesign.value, crowding: crowding.value, grouping: grouping.value }))
  let chosen = false
  let unitsChosen = false
  const styleChosen = { design: false, crowding: false, grouping: false, coreFill: false, deepTint: false, linkByName: false }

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
      const raw = await getSetting(LANE_KEY)
      const units: unknown = raw === null ? null : JSON.parse(raw)
      if (!unitsChosen && isLaneUnits(units)) laneUnits.value = units
    } catch {
      // keeps the default
    }
    try {
      const design: unknown = JSON.parse((await getSetting(DESIGN_KEY)) ?? 'null')
      if (!styleChosen.design && EVENT_DESIGNS.includes(design as EventDesign)) eventDesign.value = design as EventDesign
      const packing: unknown = JSON.parse((await getSetting(CROWDING_KEY)) ?? 'null')
      if (!styleChosen.crowding && CROWDINGS.includes(packing as Crowding)) crowding.value = packing as Crowding
      const merge: unknown = JSON.parse((await getSetting(GROUPING_KEY)) ?? 'null')
      if (!styleChosen.grouping && GROUPINGS.includes(merge as Grouping)) grouping.value = merge as Grouping
      const fill: unknown = JSON.parse((await getSetting(CORE_FILL_KEY)) ?? 'null')
      if (!styleChosen.coreFill && CORE_FILLS.includes(fill as CoreFill)) coreFill.value = fill as CoreFill
      const deep: unknown = JSON.parse((await getSetting(DEEP_TINT_KEY)) ?? 'null')
      if (!styleChosen.deepTint && typeof deep === 'boolean') deepTint.value = deep
      const byName: unknown = JSON.parse((await getSetting(LINK_BY_NAME_KEY)) ?? 'null')
      if (!styleChosen.linkByName && LINK_BY_NAMES.includes(byName as LinkByName)) linkByName.value = byName as LinkByName
    } catch {
      // keeps the defaults
    }
  }

  async function setEventDesign(value: EventDesign) {
    styleChosen.design = true
    eventDesign.value = value
    try {
      await setSetting(DESIGN_KEY, JSON.stringify(value))
    } catch (error) {
      toast.pushError(error)
    }
  }

  async function setGrouping(value: Grouping) {
    styleChosen.grouping = true
    grouping.value = value
    try {
      await setSetting(GROUPING_KEY, JSON.stringify(value))
    } catch (error) {
      toast.pushError(error)
    }
  }

  async function setLinkByName(value: LinkByName) {
    styleChosen.linkByName = true
    linkByName.value = value
    try {
      await setSetting(LINK_BY_NAME_KEY, JSON.stringify(value))
    } catch (error) {
      toast.pushError(error)
    }
  }

  async function setCoreFill(value: CoreFill) {
    styleChosen.coreFill = true
    coreFill.value = value
    try {
      await setSetting(CORE_FILL_KEY, JSON.stringify(value))
    } catch (error) {
      toast.pushError(error)
    }
  }

  async function setDeepTint(value: boolean) {
    styleChosen.deepTint = true
    deepTint.value = value
    try {
      await setSetting(DEEP_TINT_KEY, JSON.stringify(value))
    } catch (error) {
      toast.pushError(error)
    }
  }

  async function setCrowding(value: Crowding) {
    styleChosen.crowding = true
    crowding.value = value
    try {
      await setSetting(CROWDING_KEY, JSON.stringify(value))
    } catch (error) {
      toast.pushError(error)
    }
  }

  async function setLaneUnits(value: number) {
    unitsChosen = true
    laneUnits.value = value
    try {
      await setSetting(LANE_KEY, JSON.stringify(value))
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

  return { rowGap, rowPitch, laneUnits, eventDesign, crowding, grouping, coreFill, deepTint, linkByName, style, load, setRowGap, setLaneUnits, setEventDesign, setCrowding, setGrouping, setCoreFill, setDeepTint, setLinkByName }
})
