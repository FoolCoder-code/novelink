import type { EffectiveEvent, Lane } from '@/api/timeline'
import type { Ruleset } from '@/db/calendar'
import { compareDates, endEdge, indexAt, ordinal } from './date'
import { GREGORIAN } from './rulesetMath'
import { clampStart, limitSpan, ticksBetween, ticksPerYearOn, TICK_PX, type Scale } from './scale'

const MARKER_PX = 28
/** The narrowest a range is drawn, so one far shorter than a pixel still shows where it is. */
export const HAIR_PX = 2
const GAP_PX = 8
/** Outer height of a range bar and of a point marker. Names sit beside them, so a row needs no more. */
export const RANGE_BLOCK_PX = 28
export const DEFAULT_ROW_PITCH = 38
/** Padding and handles a range bar needs on top of its name. */
const BAR_PAD_PX = 28

/** Drawn width of a name at 12px: 13px per CJK character, 7px otherwise. */
export function nameWidth(title: string): number {
  const cjk = [...title].filter((c) => c.charCodeAt(0) > 0x2e80).length
  return cjk * 13 + ([...title].length - cjk) * 7
}

/** A range bar holds its name inside only when it is wide enough; otherwise the name is drawn beside it. */
export function nameFits(width: number, title: string): boolean {
  return width >= nameWidth(title) + BAR_PAD_PX
}

export interface PlacedEvent {
  event: EffectiveEvent
  x: number
  width: number
  /** Horizontal footprint of the block and its label, on the same axis as `x`. Stacking uses it. */
  span: { left: number; right: number }
  /** Stacking row inside its lane. Overlapping events move down, never shrink. */
  row: number
    /** A range narrower than a marker at this scale. It is drawn at its true place and width, at least HAIR_PX, with its name beside it and no ends to drag. */
  compact: boolean
}

export interface LaneLayout {
  /** Null collects scheduled events whose lane is missing or unknown. */
  laneId: string | null
  items: PlacedEvent[]
  rows: number
  /** Top of each stacking row, measured from the lane top. */
  rowTops: number[]
  /** Height of all rows with half a row gap above the first and below the last, without the track padding. */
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

/** The visible window: its left edge (null opens where the events are densest) and its width in years. */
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
  const extremes = scheduled.flatMap((e) => dateSpan(e, ruleset))
  const eventFrom = extremes.length ? Math.floor(Math.min(...extremes)) - 1 : null
  const eventTo = extremes.length ? Math.ceil(Math.max(...extremes)) + 1 : null
  const starts = scheduled.map((e) => ordinal(e.event.start!, ruleset))
  const start = clampStart(window?.start ?? densestStart(starts, window?.years ?? 0) ?? eventFrom ?? 0, limitSpan(window?.years ?? 0))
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

/**
 * A window `years` wide centred on the first stretch half that wide that holds the most event starts. A story often starts
 * with some history long before its main events, and the view should open on the events, the busiest in the middle.
 */
export function densestStart(starts: number[], years: number): number | null {
  if (starts.length === 0 || years <= 0) return null
  const sorted = [...starts].sort((a, b) => a - b)
  const reach = years / 2
  let best = 0
  let most = 0
  for (let i = 0, j = 0; i < sorted.length; i++) {
    while (j < sorted.length && sorted[j]! < sorted[i]! + reach) j++
    if (j - i > most) [best, most] = [i, j - i]
  }
  return (sorted[best]! + sorted[best + most - 1]!) / 2 - years / 2
}

/** Mono 11px: the width of one character and the gap kept after a label. */
const LABEL_CHAR_PX = 7
const LABEL_GAP_PX = 8

/** Ticks whose label fits before the next tick. A short unit, such as a five-day month, keeps its line but not its label. */
export function roomyTicks(ticks: TimelineTick[], pxPerYear: number): TimelineTick[] {
  return ticks.filter((t, i) => {
    const next = ticks[i + 1]
    return !next || (next.position - t.position) * pxPerYear >= t.label.length * LABEL_CHAR_PX + LABEL_GAP_PX
  })
}

const LABEL_PARTS = /^(Y-?\d+)(?:-(\d+))?(?:-(\d+))?(?: (\d+:00))?$/

/**
 * A tick label with the leading fields it shares with `before` left out, so the axis shows what changes: `20:00`
 * after `Y301-07-16 19:00`, `07-17 00:00` when the day turns. A changed day keeps its month beside it, and a
 * changed year shows the whole date. Without `before` the label is whole.
 */
export function changedLabel(label: string, before: string | null): string {
  const now = LABEL_PARTS.exec(label)
  const prev = before === null ? null : LABEL_PARTS.exec(before)
  if (!now || !prev || now[1] !== prev[1]) return label
  const [, , month, day, hour] = now
  if (month !== prev[2] || day !== prev[3]) return [month, day].filter(Boolean).join('-') + (hour ? ` ${hour}` : '')
  return hour ?? label
}

/**
 * The labels as the axis shows them: the first one fully in view, from `viewStart` on, is whole, and every other
 * shows only what changes. Those left of the view are cut by its edge, so they stay short too.
 */
export function shownTicks(ticks: TimelineTick[], viewStart: number): (TimelineTick & { shown: string })[] {
  let before: string | null = null
  let whole = false
  return ticks.map((t) => {
    const first = !whole && t.position >= viewStart
    if (first) whole = true
    const shown = first || before === null ? t.label : changedLabel(t.label, before)
    before = t.label
    return { ...t, shown }
  })
}

/** A quarter view past each edge: a slide shows that much of where the view was before it settles. */
export const SLIDE_SHARE = 0.25

function windowTicks(start: number, years: number, scale: Scale, ruleset: Ruleset): TimelineTick[] {
  const edge = Math.max(1 / ticksPerYearOn(scale, ruleset), years * SLIDE_SHARE)
  return ticksBetween(start - edge, start + years + edge, scale, ruleset)
}

function dateSpan({ event }: EffectiveEvent, ruleset: Ruleset): number[] {
  if (!event.start) return []
  return event.end ? [ordinal(event.start, ruleset), ordinal(endEdge(event.end, event.precision, ruleset), ruleset)] : [ordinal(event.start, ruleset)]
}

/** Half-open hour span [from, to) that an event occupies. A point occupies its hour. */
interface Occupancy {
  from: number
  to: number
  point: boolean
}

function occupancyOf(event: EffectiveEvent, ruleset: Ruleset): Occupancy {
  const from = indexAt(event.event.start!, 'hour', ruleset)
  const to = event.event.end ? indexAt(endEdge(event.event.end, event.event.precision, ruleset), 'hour', ruleset) : from
  return to > from ? { from, to, point: false } : { from, to: from + 1, point: true }
}

/** Two items clash when their time overlaps or their drawn footprints, names included, reach each other on screen. */
function clashes(a: PlacedEvent & { occupancy: Occupancy }, b: PlacedEvent & { occupancy: Occupancy }): boolean {
  if (a.occupancy.from < b.occupancy.to && b.occupancy.from < a.occupancy.to) return true
  const gap = a.occupancy.point || b.occupancy.point ? GAP_PX : 0
  return a.span.left < b.span.right + gap && b.span.left < a.span.right + gap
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
    const { x, width, span, compact } = measure(event, from, px, ruleset)
    const item = { event, x, width, span, compact, row: 0, occupancy: occupancyOf(event, ruleset) }
    item.row = rows.findIndex((row) => row.every((other) => !clashes(item, other)))
    if (item.row < 0) {
      item.row = rows.length
      rows.push([])
    }
    rows[item.row].push(item)
    return item
  })
  const rowCount = rows.length || 1
  return { laneId, items: items.map(({ occupancy: _, ...placed }) => placed), rows: rowCount, rowTops: rowTopsOf(rowCount, rowPitch), height: rowCount * rowHeight(rowPitch) }
}

/** A rail with no events: one empty row, sized as the layout sizes it. */
export function emptyLane(laneId: string | null, rowPitch = DEFAULT_ROW_PITCH): LaneLayout {
  return { laneId, items: [], rows: 1, rowTops: rowTopsOf(1, rowPitch), height: rowHeight(rowPitch) }
}

/**
 * Half the row gap above the first row. Each row is an event tall plus a gap, so the last row's gap leaves the same half
 * below it: a lane is only as tall as its rows, with even space at top and bottom, and an empty lane is one row tall.
 */
export function rowInset(rowPitch: number): number {
  return (rowHeight(rowPitch) - RANGE_BLOCK_PX) / 2
}

function rowTopsOf(count: number, rowPitch: number): number[] {
  return Array.from({ length: count }, (_, i) => rowInset(rowPitch) + i * rowHeight(rowPitch))
}

/** A row is at least as tall as a marker or bar. */
function rowHeight(rowPitch: number): number {
  return Math.max(RANGE_BLOCK_PX, rowPitch)
}

/**
 * Where an event is drawn: `x` is its drawn left edge. A range starts exactly at its start; a point's marker is
 * centred on its time. Names sit right of a marker, and right of a bar too short to hold them. The span covers both.
 */
function measure(event: EffectiveEvent, from: number, px: number, ruleset: Ruleset) {
  const start = event.event.start!
  const end = event.event.end
  const at = (ordinal(start, ruleset) - from) * px
  const nameSpan = nameWidth(event.event.title) + GAP_PX
  if (!end) {
    const x = at - MARKER_PX / 2
    return { x, width: MARKER_PX, compact: false, span: { left: x, right: x + MARKER_PX + nameSpan } }
  }
  const trueWidth = (ordinal(endEdge(end, event.event.precision, ruleset), ruleset) - ordinal(start, ruleset)) * px
  if (trueWidth < MARKER_PX) {
    const width = Math.max(HAIR_PX, trueWidth)
    return { x: at, width, compact: true, span: { left: at, right: at + width + nameSpan } }
  }
  return { x: at, width: trueWidth, compact: false, span: { left: at, right: at + trueWidth + (nameFits(trueWidth, event.event.title) ? 0 : nameSpan) } }
}
