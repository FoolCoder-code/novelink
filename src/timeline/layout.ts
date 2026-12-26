import type { EffectiveEvent, Lane, Precision } from '@/api/timeline'
import type { Ruleset } from '@/db/calendar'
import { compareDates, endEdge, endPrecision, indexAt, ordinal } from './date'
import { elapsed } from './elapsed'
import { GREGORIAN } from './rulesetMath'
import { clampStart, limitSpan, precisionOf, ticksBetween, ticksPerYearOn, TICK_PX, type Scale } from './scale'

const MARKER_PX = 28
/** The narrowest a range is drawn, so one far shorter than a pixel still shows where it is. */
export const HAIR_PX = 2
const GAP_PX = 8
/** Outer height of a range bar and of a point marker. Names sit beside them, so a row needs no more. */
export const RANGE_BLOCK_PX = 28
export const DEFAULT_ROW_PITCH = 38
/** Padding and handles a range bar needs on top of its name. */
const BAR_PAD_PX = 28
/** A point's mark: as wide as this, centred on its time. */
export const POINT_PX = 10
/** Space between a core and the tag that holds its name. */
export const TAG_GAP_PX = 4
/** A name tag's padding and border on top of its name. */
const TAG_PAD_PX = 16
/** A name card's padding and border on top of its name. */
const CARD_PAD_PX = 18
/** An origin badge beside a name, with its gap. */
const BADGE_PX = 16

/**
 * How events look. `core`: the exact time as one bar at every width, the name inside it or in a framed tag beside
 * it. `triangle`: the same, with a triangle under bars too thin to aim at. `card`: a framed name card, with the
 * exact time as a rail along its bottom.
 */
export type EventDesign = 'core' | 'triangle' | 'card'
/**
 * How a crowded lane packs. `stack`: an event moves down a row until all of it, name included, fits. `time`: only
 * events that overlap in time move down, so lanes stay short, and a name with no room is left for the tooltip.
 */
export type Crowding = 'stack' | 'time'
/**
 * How a run of short events merges. `off`: never. `beam`: one I-beam from the run's first start to its last end,
 * with a count beside it. `chip`: one count chip.
 */
export type Grouping = 'off' | 'beam' | 'chip'
export interface LayoutStyle {
  design: EventDesign
  crowding: Crowding
  grouping: Grouping
  /** The text a group of `count` events shows, so its width can be measured. */
  groupText?: (count: number) => string
  /** The room before an outside name, when it is more than TAG_GAP_PX: a link at that end turns in it. */
  roomBeforeName?: (eventId: string) => number
}
export const DEFAULT_STYLE: LayoutStyle = { design: 'core', crowding: 'stack', grouping: 'beam' }
/** The fewest short events that merge into a group. */
export const GROUP_MIN = 3
/** A count chip's padding and border on top of its text. */
const CHIP_PAD_PX = 22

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
  /** Left of the core: the exact start of a range, or a point's mark, centred on its time. */
  x: number
  /** Width of the core: a range's exact width, at least HAIR_PX, or a point's mark. */
  width: number
  /** Whether the name is drawn in the core, or in the card, rather than in a tag beside the core. */
  inside: boolean
  /** How far right of `x` the event is drawn: its core and its tag, or its card. */
  extent: number
  /** Whether the name has no room and is left for the tooltip, as packing by time can leave it. */
  nameHidden: boolean
  /** The key of the group this event is merged into, which draws it; null when it is drawn on its own. */
  group: string | null
  /** Horizontal footprint of the block and its label, on the same axis as `x`. Stacking uses it. */
  span: { left: number; right: number }
  /** Stacking row inside its lane. Overlapping events move down, never shrink. */
  row: number
    /** A range narrower than a marker at this scale. It is drawn at its true place and width, at least HAIR_PX, with its name beside it and no ends to drag. */
  compact: boolean
}

/** A run of short events drawn as one: at the top of its lane, from its first start to where its last one ends. */
export interface PlacedGroup {
  /** The first member's id, which names the group. */
  key: string
  members: EffectiveEvent[]
  /** The unit every member's length fills, finer than the view's. */
  level: Precision
  x: number
  width: number
  /** How far right of `x` it is drawn, its count included. */
  extent: number
  row: number
  text: string
}

export interface LaneLayout {
  /** Null collects scheduled events whose lane is missing or unknown. */
  laneId: string | null
  /** Every event, merged ones included, which name their group; groups draw those. */
  items: PlacedEvent[]
  groups: PlacedGroup[]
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
  style: LayoutStyle = DEFAULT_STYLE,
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
    layoutLane(lane.id, byLane.get(lane.id) ?? [], from, px, rowPitch, ruleset, pendingLane === lane.id ? pending : null, style, scale),
  )
  const unlaned = byLane.get(null)
  if (unlaned?.length || pendingLane === null) {
    laneLayouts.push(layoutLane(null, unlaned ?? [], from, px, rowPitch, ruleset, pendingLane === null ? pending : null, style, scale))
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

/**
 * Two items clash when their time overlaps. Stacked, they also clash when what is drawn of them, names included,
 * would reach each other on screen; a name keeps a gap from what follows it.
 */
type Clashing = Pick<PlacedEvent, 'width' | 'extent' | 'span'> & { occupancy: Occupancy }
function clashes(a: Clashing, b: Clashing, crowding: Crowding): boolean {
  if (a.occupancy.from < b.occupancy.to && b.occupancy.from < a.occupancy.to) return true
  if (crowding === 'time') return false
  // The gap follows a name or a point mark; a bare core may touch what comes after it.
  const gap = (item: Clashing) => (item.extent > item.width || item.occupancy.point ? GAP_PX : 0)
  return a.span.left < b.span.right + gap(b) && b.span.left < a.span.right + gap(a)
}

const LEVELS: Precision[] = ['hour', 'day', 'month', 'year']

/** The largest unit an event's length fills at least once, in its own calendar. A point counts at its precision. */
export function eventLevel(event: EffectiveEvent, ruleset: Ruleset): Precision {
  const { start, end, precision } = event.event
  if (!start) return 'year'
  if (!end) return endPrecision(start, precision)
  const span = elapsed(start, end, ruleset, precision)
  if (!span) return 'hour'
  return span.years > 0 ? 'year' : span.months > 0 ? 'month' : span.days > 0 ? 'day' : 'hour'
}

/**
 * Runs of short events to merge: of one level, finer than the view's unit, each within a quarter unit of the one
 * before, the whole run within one unit, and at least GROUP_MIN of them. A longer event never joins a shorter
 * one's run. Runs come from the lane's own events, not the window, so panning does not regroup them.
 */
function groupRuns(events: EffectiveEvent[], scale: Scale, ruleset: Ruleset): EffectiveEvent[][] {
  const unit = 1 / ticksPerYearOn(scale, ruleset)
  const view = LEVELS.indexOf(precisionOf(scale))
  const runs: EffectiveEvent[][] = []
  const byLevel = new Map<Precision, EffectiveEvent[]>()
  for (const event of events) {
    const level = eventLevel(event, ruleset)
    if (LEVELS.indexOf(level) >= view) continue
    byLevel.set(level, [...(byLevel.get(level) ?? []), event])
  }
  for (const members of byLevel.values()) {
    const edgeOf = (e: EffectiveEvent) => (e.event.end ? ordinal(endEdge(e.event.end, e.event.precision, ruleset), ruleset) : ordinal(e.event.start!, ruleset))
    let run: EffectiveEvent[] = []
    let first = 0
    let last = 0
    const flush = () => {
      if (run.length >= GROUP_MIN) runs.push(run)
      run = []
    }
    for (const event of members) {
      const start = ordinal(event.event.start!, ruleset)
      if (run.length > 0 && (start - last > unit / 4 || edgeOf(event) - first > unit)) flush()
      if (run.length === 0) first = start
      run.push(event)
      last = Math.max(run.length === 1 ? start : last, edgeOf(event))
    }
    flush()
  }
  return runs
}

function layoutLane(
  laneId: string | null,
  events: EffectiveEvent[],
  from: number,
  px: number,
  rowPitch: number,
  ruleset: Ruleset,
  pending: EffectiveEvent | null,
  style: LayoutStyle,
  scale: Scale,
): LaneLayout {
  const sorted = [...events].sort((a, b) => compareDates(a.event.start!, b.event.start!))
  const ordered = pending ? [...sorted, pending] : sorted
  // Merged runs are packed first, so each takes the topmost row it fits; other events may share that row where no
  // group is. The draft never merges, so it always shows where it goes.
  const runs = style.grouping === 'off' ? [] : groupRuns(sorted, scale, ruleset)
  type Packed = Pick<PlacedEvent, 'x' | 'width' | 'extent' | 'span'> & { occupancy: Occupancy }
  const rows: Packed[][] = []
  const place = (entry: Packed): number => {
    let row = rows.findIndex((r) => r.every((other) => !clashes(entry, other, style.crowding)))
    if (row < 0) {
      row = rows.length
      rows.push([])
    }
    rows[row]!.push(entry)
    return row
  }
  const memberOf = new Map<string, PlacedGroup>()
  const groups = runs.map((members) => {
    const start = ordinal(members[0]!.event.start!, ruleset)
    const edge = Math.max(...members.map((e) => (e.event.end ? ordinal(endEdge(e.event.end, e.event.precision, ruleset), ruleset) : ordinal(e.event.start!, ruleset))))
    const x = (start - from) * px
    const width = Math.max(HAIR_PX, (edge - start) * px)
    const text = style.groupText?.(members.length) ?? `${members.length} 個事件`
    const room = Math.max(TAG_GAP_PX, ...members.map((m) => style.roomBeforeName?.(m.event.id) ?? TAG_GAP_PX))
    const extent = style.grouping === 'chip' ? Math.max(width, nameWidth(text) + CHIP_PAD_PX) : width + room + nameWidth(text) + TAG_PAD_PX
    const group: PlacedGroup = { key: members[0]!.event.id, members, level: eventLevel(members[0]!, ruleset), x, width, extent, row: 0, text }
    const hours = members.map((m) => occupancyOf(m, ruleset))
    const occupancy = { from: Math.min(...hours.map((o) => o.from)), to: Math.max(...hours.map((o) => o.to)), point: false }
    group.row = place({ x, width, extent, span: { left: x, right: x + extent }, occupancy })
    for (const member of members) memberOf.set(member.event.id, group)
    return group
  })
  const items = ordered.map((event) => {
    const measured = measure(event, from, px, ruleset, style.design)
    const { x, width, compact, inside } = measured
    const room = inside ? TAG_GAP_PX : (style.roomBeforeName?.(event.event.id) ?? TAG_GAP_PX)
    const extent = measured.extent + Math.max(0, room - TAG_GAP_PX)
    const span = { left: x, right: x + extent }
    const group = memberOf.get(event.event.id)
    const item = { event, x, width, span, compact, inside, extent, nameHidden: false, group: group?.key ?? null, row: group?.row ?? 0, occupancy: occupancyOf(event, ruleset) }
    if (!group) item.row = place(item)
    return item
  })
  // Packed by time, a name that would run into the next event on its row has no room: the tooltip shows it.
  if (style.crowding === 'time') {
    for (const item of items) {
      if (item.group !== null || (item.inside && style.design !== 'card')) continue
      item.nameHidden = rows[item.row]!.some((other) => other !== item && other.x > item.x - 0.5 && other.x < item.x + item.extent + GAP_PX)
    }
  }
  const rowCount = rows.length || 1
  return { laneId, items: items.map(({ occupancy: _, ...placed }) => placed), groups, rows: rowCount, rowTops: rowTopsOf(rowCount, rowPitch), height: rowCount * rowHeight(rowPitch) }
}

/** A rail with no events: one empty row, sized as the layout sizes it. */
export function emptyLane(laneId: string | null, rowPitch = DEFAULT_ROW_PITCH): LaneLayout {
  return { laneId, items: [], groups: [], rows: 1, rowTops: rowTopsOf(1, rowPitch), height: rowHeight(rowPitch) }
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
 * Where an event is drawn. Its core holds its exact time: a range from its start to where its last unit ends, at
 * least HAIR_PX wide, or a point's mark centred on its time. Its name goes in the core when it fits there, else in a
 * tag beside it; the card design holds every name in a card at least as wide as the core.
 */
export function measure(event: EffectiveEvent, from: number, px: number, ruleset: Ruleset, design: EventDesign) {
  const start = event.event.start!
  const end = event.event.end
  const at = (ordinal(start, ruleset) - from) * px
  const name = nameWidth(event.event.title) + (event.source === 'own' ? 0 : BADGE_PX)
  const point = end === null
  const trueWidth = point ? 0 : (ordinal(endEdge(end, event.event.precision, ruleset), ruleset) - ordinal(start, ruleset)) * px
  const x = point ? at - POINT_PX / 2 : at
  const width = point ? POINT_PX : Math.max(HAIR_PX, trueWidth)
  const compact = !point && trueWidth < MARKER_PX
  if (design === 'card') return { x, width, compact, inside: true, extent: Math.max(width, name + CARD_PAD_PX) }
  const inside = !point && width >= name + BAR_PAD_PX
  return { x, width, compact, inside, extent: inside ? width : width + TAG_GAP_PX + name + TAG_PAD_PX }
}
