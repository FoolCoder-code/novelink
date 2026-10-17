import type { EffectiveEvent, EventDate, Lane } from '@/api/timeline'
import { compareDates, ordinal } from './date'
import { pxPerYear, tickLabel, ticksPerYear, type Scale } from './scale'

const MARKER_PX = 28
const CHAR_PX = 12
const GAP_PX = 8

export interface PlacedEvent {
  event: EffectiveEvent
  x: number
  width: number
  /** Horizontal space for the block and its label. Stacking uses it. */
  extent: number
  /** Stacking row inside its lane. Overlapping events move down, never shrink. */
  row: number
}

export interface LaneLayout {
  /** Null collects scheduled events whose lane is missing or unknown. */
  laneId: string | null
  items: PlacedEvent[]
  rows: number
}

export interface TimelineTick {
  /** Position on the year axis. */
  position: number
  label: string
}

export interface TimelineLayout {
  from: number
  to: number
  pxPerYear: number
  width: number
  ticks: TimelineTick[]
  lanes: LaneLayout[]
}

/** Lays out scheduled events on a year axis at the scale and zoom, one row group per lane. Unscheduled events are left out. */
export function buildLayout(events: EffectiveEvent[], lanes: Lane[], scale: Scale = 'year', zoom = 1): TimelineLayout {
  const px = pxPerYear(scale) * zoom
  const scheduled = events.filter((e) => e.event.start !== null)
  const extremes = scheduled.flatMap((e) => dateSpan(e.event.start, e.event.end))
  const from = extremes.length ? Math.floor(Math.min(...extremes)) - 1 : 0
  const to = extremes.length ? Math.ceil(Math.max(...extremes)) + 1 : 1

  const knownLanes = new Set(lanes.map((lane) => lane.id))
  const byLane = new Map<string | null, EffectiveEvent[]>()
  for (const e of scheduled) {
    const key = e.event.laneId !== null && knownLanes.has(e.event.laneId) ? e.event.laneId : null
    byLane.set(key, [...(byLane.get(key) ?? []), e])
  }

  const laneLayouts = lanes.map((lane) => layoutLane(lane.id, byLane.get(lane.id) ?? [], from, px))
  const unlaned = byLane.get(null)
  if (unlaned?.length) laneLayouts.push(layoutLane(null, unlaned, from, px))

  return { from, to, pxPerYear: px, width: (to - from) * px, ticks: ticksBetween(from, to, scale), lanes: laneLayouts }
}

function ticksBetween(from: number, to: number, scale: Scale): TimelineTick[] {
  const per = ticksPerYear(scale)
  return Array.from({ length: (to - from) * per + 1 }, (_, i) => {
    const year = from + Math.floor(i / per)
    const index = i % per
    return { position: year + index / per, label: tickLabel(scale, year, index) }
  })
}

function dateSpan(start: EventDate | null, end: EventDate | null): number[] {
  if (!start) return []
  return end ? [ordinal(start), ordinal(end)] : [ordinal(start)]
}

function layoutLane(laneId: string | null, events: EffectiveEvent[], from: number, px: number): LaneLayout {
  const sorted = [...events].sort((a, b) => compareDates(a.event.start!, b.event.start!))
  const rowEnds: number[] = []
  const items = sorted.map((event) => {
    const { x, width, extent } = measure(event, from, px)
    let row = rowEnds.findIndex((end) => end <= x)
    if (row < 0) {
      row = rowEnds.length
      rowEnds.push(0)
    }
    rowEnds[row] = x + extent + GAP_PX
    return { event, x, width, extent, row }
  })
  return { laneId, items, rows: Math.max(rowEnds.length, 1) }
}

/** `extent` is the horizontal space the block and its label need, used for stacking. */
function measure(event: EffectiveEvent, from: number, px: number) {
  const start = event.event.start!
  const end = event.event.end
  const x = (ordinal(start) - from) * px
  if (!end) {
    const labelPx = [...event.event.title].length * CHAR_PX + GAP_PX
    return { x, width: MARKER_PX, extent: Math.max(MARKER_PX, labelPx) }
  }
  const width = Math.max(MARKER_PX, (ordinal(end) - ordinal(start)) * px)
  return { x, width, extent: width }
}
