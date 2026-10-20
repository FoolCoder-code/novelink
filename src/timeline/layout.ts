import type { EffectiveEvent, EventDate, Lane } from '@/api/timeline'
import type { Ruleset } from '@/db/calendar'
import { compareDates, indexAt, ordinal } from './date'
import { GREGORIAN } from './rulesetMath'
import { clampStart, limitSpan, ticksBetween, ticksPerYearOn, TICK_PX, type Scale } from './scale'

const MARKER_PX = 28
const CHAR_PX = 12
const GAP_PX = 8
/** A point marker plus its label, which ends 48px below the block top. */
export const POINT_FOOTPRINT_PX = 48
/** Outer height of a range bar. */
export const RANGE_BLOCK_PX = 28
export const DEFAULT_ROW_PITCH = 56

export interface PlacedEvent {
  event: EffectiveEvent
  x: number
  width: number
  /** Horizontal footprint of the block and its label, on the same axis as `x`. Stacking uses it. */
  span: { left: number; right: number }
  /** Stacking row inside its lane. Overlapping events move down, never shrink. */
  row: number
}

export interface LaneLayout {
  /** Null collects scheduled events whose lane is missing or unknown. */
  laneId: string | null
  items: PlacedEvent[]
  rows: number
  /** Top of each stacking row, measured from the lane top. */
  rowTops: number[]
  /** Height of all rows plus the blank row below them, without the track padding. */
  height: number
}

export interface TimelineTick {
  /** Position on the year axis. */
  position: number
  label: string
}

export interface TimelineLayout {
  /** Year at x = 0. With a window it is the window's whole year, so offsets stay small far from the events. */
  from: number
  to: number
  /** Left edge of the view, after the clamp. Without a window it is the opening point. */
  start: number
  /** The year before the first scheduled event, or null with none. The opening point lands here. */
  eventFrom: number | null
  /** The year after the last scheduled event, or null with none. */
  eventTo: number | null
  pxPerYear: number
  width: number
  ticks: TimelineTick[]
  lanes: LaneLayout[]
}

/** The visible window: its left edge (null opens at the first event) and its width in years. */
export interface TickWindow {
  start: number | null
  years: number
}

/**
 * Lays out scheduled events on a year axis at the scale and zoom, one row group per lane. Unscheduled events are left
 * out. With a window, only the ticks in it are built, plus the unit on each edge. The row pitch is the distance between
 * the starts of stacked rows, never less than the rows' content needs. `pending` packs after the saved events on its
 * rail, so the saved rows stay where the real chips draw them.
 */
export function buildLayout(
  events: EffectiveEvent[],
  lanes: Lane[],
  scale: Scale = 'year',
  zoom = 1,
  window?: TickWindow,
  rowPitch = DEFAULT_ROW_PITCH,
  ruleset: Ruleset = GREGORIAN,
  pending: EffectiveEvent | null = null,
): TimelineLayout {
  const px = TICK_PX * ticksPerYearOn(scale, ruleset) * zoom
  const scheduled = events.filter((e) => e.event.start !== null)
  const extremes = scheduled.flatMap((e) => dateSpan(e.event.start, e.event.end, ruleset))
  const eventFrom = extremes.length ? Math.floor(Math.min(...extremes)) - 1 : null
  const eventTo = extremes.length ? Math.ceil(Math.max(...extremes)) + 1 : null
  const start = clampStart(window?.start ?? eventFrom ?? 0, limitSpan(window?.years ?? 0))
  const from = window ? Math.floor(start) : (eventFrom ?? 0)
  const to = window ? Math.ceil(start + window.years) + 1 : (eventTo ?? 1)

  const knownLanes = new Set(lanes.map((lane) => lane.id))
  const laneKey = (e: EffectiveEvent) => (e.event.laneId !== null && knownLanes.has(e.event.laneId) ? e.event.laneId : null)
  const byLane = new Map<string | null, EffectiveEvent[]>()
  for (const e of scheduled) {
    const key = laneKey(e)
    byLane.set(key, [...(byLane.get(key) ?? []), e])
  }
  const pendingLane = pending ? laneKey(pending) : undefined

  const laneLayouts = lanes.map((lane) =>
    layoutLane(lane.id, byLane.get(lane.id) ?? [], from, px, rowPitch, ruleset, pendingLane === lane.id ? pending : null),
  )
  const unlaned = byLane.get(null)
  if (unlaned?.length || pendingLane === null) {
    laneLayouts.push(layoutLane(null, unlaned ?? [], from, px, rowPitch, ruleset, pendingLane === null ? pending : null))
  }

  const ticks = window ? windowTicks(start, window.years, scale, ruleset) : ticksBetween(from, to, scale, ruleset)
  return { from, to, start, eventFrom, eventTo, pxPerYear: px, width: (to - from) * px, ticks, lanes: laneLayouts }
}

function windowTicks(start: number, years: number, scale: Scale, ruleset: Ruleset): TimelineTick[] {
  const edge = 1 / ticksPerYearOn(scale, ruleset)
  return ticksBetween(start - edge, start + years + edge, scale, ruleset)
}

function dateSpan(start: EventDate | null, end: EventDate | null, ruleset: Ruleset): number[] {
  if (!start) return []
  return end ? [ordinal(start, ruleset), ordinal(end, ruleset)] : [ordinal(start, ruleset)]
}

/** Half-open hour span [from, to) that an event occupies. A point occupies its hour. */
interface Occupancy {
  from: number
  to: number
  point: boolean
}

function occupancyOf(event: EffectiveEvent, ruleset: Ruleset): Occupancy {
  const from = indexAt(event.event.start!, 'hour', ruleset)
  const to = event.event.end ? indexAt(event.event.end, 'hour', ruleset) : from
  return to > from ? { from, to, point: false } : { from, to: from + 1, point: true }
}

/** Two items clash when their time overlaps. Points also clash when their labels reach each other on screen. */
function clashes(a: PlacedEvent & { occupancy: Occupancy }, b: PlacedEvent & { occupancy: Occupancy }): boolean {
  if (a.occupancy.from < b.occupancy.to && b.occupancy.from < a.occupancy.to) return true
  if (!a.occupancy.point && !b.occupancy.point) return false
  return a.span.left < b.span.right + GAP_PX && b.span.left < a.span.right + GAP_PX
}

function layoutLane(
  laneId: string | null,
  events: EffectiveEvent[],
  from: number,
  px: number,
  rowPitch: number,
  ruleset: Ruleset,
  pending: EffectiveEvent | null,
): LaneLayout {
  const sorted = [...events].sort((a, b) => compareDates(a.event.start!, b.event.start!))
  const ordered = pending ? [...sorted, pending] : sorted
  const rows: (PlacedEvent & { occupancy: Occupancy })[][] = []
  const items = ordered.map((event) => {
    const { x, width, span } = measure(event, from, px, ruleset)
    const item = { event, x, width, span, row: 0, occupancy: occupancyOf(event, ruleset) }
    item.row = rows.findIndex((row) => row.every((other) => !clashes(item, other)))
    if (item.row < 0) {
      item.row = rows.length
      rows.push([])
    }
    rows[item.row].push(item)
    return item
  })
  const stacked = rows.length ? rows : [[]]
  const rowTops: number[] = []
  let rowsHeight = 0
  for (const row of stacked) {
    rowTops.push(rowsHeight)
    rowsHeight += rowHeight(row, rowPitch)
  }
  return { laneId, items: items.map(({ occupancy: _, ...placed }) => placed), rows: stacked.length, rowTops, height: laneHeight(rowsHeight) }
}

/** A rail with no events: one empty row, sized as the layout sizes it. */
export function emptyLane(laneId: string | null, rowPitch = DEFAULT_ROW_PITCH): LaneLayout {
  return { laneId, items: [], rows: 1, rowTops: [0], height: laneHeight(rowHeight([], rowPitch)) }
}

/** Every lane keeps one blank row, a range event tall, below its last row, so events never fill it edge to edge. */
function laneHeight(rowsHeight: number): number {
  return rowsHeight + RANGE_BLOCK_PX
}

/** A row is at least as tall as its content: a range bar, or a point with its label. Empty rows count as points. */
function rowHeight(row: (PlacedEvent & { occupancy: Occupancy })[], rowPitch: number): number {
  const needsPoint = row.length === 0 || row.some((item) => item.occupancy.point)
  return Math.max(needsPoint ? POINT_FOOTPRINT_PX : RANGE_BLOCK_PX, rowPitch)
}

/** Point labels sit centred under their marker, so they can reach left of `x`. Range labels sit inside the bar. */
function measure(event: EffectiveEvent, from: number, px: number, ruleset: Ruleset) {
  const start = event.event.start!
  const end = event.event.end
  const x = (ordinal(start, ruleset) - from) * px
  if (!end) {
    const labelPx = [...event.event.title].length * CHAR_PX
    const centre = x + MARKER_PX / 2
    const left = Math.min(x, centre - labelPx / 2)
    const right = Math.max(x + MARKER_PX, centre + labelPx / 2)
    return { x, width: MARKER_PX, span: { left, right } }
  }
  const width = Math.max(MARKER_PX, (ordinal(end, ruleset) - ordinal(start, ruleset)) * px)
  return { x, width, span: { left: x, right: x + width } }
}
