import type { Event, EventDate, EventInput, EffectiveEvent, Precision } from '@/api/timeline'
import { formatDate, ordinal, precisionFits } from './date'
import { draftFromEvent, emptyDraft, type EventDraft, type EventField, type SavePlan } from './draft'
import { precisionOf, ticksPerYear, type Scale } from './scale'

/** Pointer travel below this many pixels is a click, not a drag. */
export const DRAG_THRESHOLD_PX = 4
/** Assumed frontend limit on a year. The backend stores years as 64-bit integers. */
export const MAX_YEAR = 1_000_000_000

/** The axis as drawn. `from` is the year at x = 0 and `pxPerYear` the zoomed width of one year. */
export interface DragAxis {
  from: number
  pxPerYear: number
  scale: Scale
}

/** A stored range on the axis. A null end is a point. */
export interface Span {
  start: EventDate
  end: EventDate | null
}

export type DragKind = 'move' | 'start' | 'end'

export interface LaneHit {
  laneId: string
  own: boolean
}

export interface LaneRect extends LaneHit {
  top: number
  bottom: number
}

export interface DragState {
  eventId: string
  kind: DragKind
  origin: Span
  originLaneId: string | null
  originX: number
  originY: number
  x: number
  y: number
  laneId: string | null
  moved: boolean
  cancelled: boolean
}

export interface DragResult {
  span: Span
  laneId: string | null
  changed: boolean
}

/** Width of one scale unit in pixels, at the current zoom. */
export function unitPx(axis: DragAxis): number {
  return axis.pxPerYear / ticksPerYear(axis.scale)
}

/** Index of the scale unit that holds the date's start. Counted from year 0, like `unitIndex`. */
export function unitOf(date: EventDate, scale: Scale): number {
  const monthsPerUnit = 12 / ticksPerYear(scale)
  return date.year * ticksPerYear(scale) + Math.floor(((date.month ?? 1) - 1) / monthsPerUnit)
}

/** The start of scale unit `unit`, at that scale's precision. */
export function dateAtUnit(unit: number, scale: Scale): EventDate {
  const per = ticksPerYear(scale)
  const year = Math.floor(unit / per)
  const index = unit - year * per
  return { year, month: scale === 'year' ? null : index * (12 / per) + 1, day: null, hour: null }
}

/** Moves a date by whole scale units. Finer fields (day, hour) stay as they are. */
export function shiftDate(date: EventDate, units: number, scale: Scale): EventDate {
  if (scale === 'year') return { ...date, year: date.year + units }
  const months = date.year * 12 + (date.month ?? 1) - 1 + units * (12 / ticksPerYear(scale))
  const year = Math.floor(months / 12)
  return { ...date, year, month: months - year * 12 + 1 }
}

export function shiftSpan(span: Span, units: number, scale: Scale): Span {
  return { start: shiftDate(span.start, units, scale), end: span.end && shiftDate(span.end, units, scale) }
}

/**
 * The span a pointer offset of `dx` pixels gives. A move shifts both ends by the nearest whole number of units.
 * A border drag snaps its edge to the nearest unit boundary. A point cannot be resized.
 */
export function candidateSpan(kind: DragKind, origin: Span, dx: number, axis: DragAxis): Span {
  if (kind === 'move') return shiftSpan(origin, Math.round(dx / unitPx(axis)), axis.scale)
  if (origin.end === null) return origin
  const edge = kind === 'start' ? origin.start : origin.end
  const units = Math.round((ordinal(edge) + dx / axis.pxPerYear) * ticksPerYear(axis.scale))
  const snapped = dateAtUnit(units, axis.scale)
  return kind === 'start' ? { start: snapped, end: origin.end } : { start: origin.start, end: snapped }
}

/** The span a keyboard step gives. Moves shift by whole units. End steps snap the end to the unit it is in. */
export function keyboardSpan(kind: 'move' | 'end', origin: Span, units: number, scale: Scale): Span {
  if (kind === 'move') return shiftSpan(origin, units, scale)
  if (origin.end === null) return origin
  return { start: origin.start, end: dateAtUnit(unitOf(origin.end, scale) + units, scale) }
}

export function sameSpan(a: Span, b: Span): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/** The lane whose band holds `y`. The top edge is inside a lane, the bottom edge is not. */
export function hitLane(y: number, lanes: LaneRect[]): LaneHit | null {
  const lane = lanes.find((rect) => y >= rect.top && y < rect.bottom)
  return lane ? { laneId: lane.laneId, own: lane.own } : null
}

/** Starts a drag. Nothing moves until the pointer passes the threshold. */
export function beginDrag(
  eventId: string,
  kind: DragKind,
  origin: Span,
  laneId: string | null,
  point: { x: number; y: number },
): DragState {
  return {
    eventId,
    kind,
    origin,
    originLaneId: laneId,
    originX: point.x,
    originY: point.y,
    x: point.x,
    y: point.y,
    laneId,
    moved: false,
    cancelled: false,
  }
}

/** Follows the pointer. A move targets the own lane under it. Any other pointer keeps the origin lane. */
export function trackDrag(state: DragState, point: { x: number; y: number }, hit: LaneHit | null): DragState {
  if (state.cancelled) return state
  const moved = state.moved || Math.hypot(point.x - state.originX, point.y - state.originY) > DRAG_THRESHOLD_PX
  const laneId = state.kind === 'move' && hit?.own ? hit.laneId : state.originLaneId
  return { ...state, x: point.x, y: point.y, moved, laneId }
}

/** Esc. A cancelled drag reports its origin and never writes. */
export function cancelDrag(state: DragState): DragState {
  return { ...state, cancelled: true }
}

/** What releasing the pointer would save. A click or a cancelled drag reports the origin, unchanged. */
export function dragResult(state: DragState, axis: DragAxis): DragResult {
  const origin = { span: state.origin, laneId: state.originLaneId, changed: false }
  if (state.cancelled || !state.moved) return origin
  const span = candidateSpan(state.kind, state.origin, state.x - state.originX, axis)
  const changed = !sameSpan(span, state.origin) || state.laneId !== state.originLaneId
  return { span, laneId: state.laneId, changed }
}

/** Whether a span has a year the stored value can hold. Returns the message, or null. */
export function rangeIssue(span: Span): { zh: string; en: string } | null {
  const years = [span.start.year, span.end?.year ?? 0]
  if (years.some((year) => !Number.isSafeInteger(year) || Math.abs(year) > MAX_YEAR)) {
    return { zh: '年份超出可表示的範圍', en: 'Year is out of range' }
  }
  return null
}

/** Precision stays when the new start still fits it. Otherwise the scale's precision applies. */
function precisionFor(current: Precision | null, start: EventDate, scale: Scale): Precision {
  return current !== null && precisionFits(current, start) ? current : precisionOf(scale)
}

/** The draft a span would save. The event's title, places and people carry over. Call `draftIssue` on the result. */
export function draftForSpan(event: Event, span: Span, laneId: string | null, scale: Scale): EventDraft {
  const draft = draftFromEvent(event)
  draft.start = { ...span.start }
  draft.end = span.end ? { ...span.end } : emptyDraft().start
  draft.precision = precisionFor(event.precision, span.start, scale)
  draft.laneId = laneId
  return draft
}

const DATE_FIELDS: EventField[] = ['start', 'end', 'precision']

/** Own events update in place. Inherited events override the date group and the lane only when either changed. */
export function planDragSave(event: EffectiveEvent, input: EventInput): SavePlan {
  if (event.source === 'own') return { kind: 'update', id: event.event.id, input }
  const changed = (field: EventField) => JSON.stringify(input[field]) !== JSON.stringify(event.event[field])
  const fields: EventField[] = DATE_FIELDS.some(changed) ? [...DATE_FIELDS] : []
  if (changed('laneId')) fields.push('laneId')
  return {
    kind: 'override',
    groupEventId: event.event.id,
    overrides: fields.map((field) => ({ field, valueJson: JSON.stringify(input[field]) })),
  }
}

export type KeyboardAction = { kind: 'move' | 'end'; units: number } | { kind: 'lane'; delta: -1 | 1 }

/**
 * Alt+Left/Right moves by a unit, Alt+Shift+Left/Right moves the end, and Alt+Up/Down changes lane.
 * Any other key returns null.
 */
export function keyboardAction(key: string, alt: boolean, shift: boolean): KeyboardAction | null {
  if (!alt) return null
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const units = key === 'ArrowRight' ? 1 : -1
    return { kind: shift ? 'end' : 'move', units }
  }
  if (shift || (key !== 'ArrowUp' && key !== 'ArrowDown')) return null
  return { kind: 'lane', delta: key === 'ArrowUp' ? -1 : 1 }
}

/** The own lane one step away, or null at the ends. A lane that is not own starts from the nearest end. */
export function adjacentOwnLane(ownIds: string[], current: string | null, delta: -1 | 1): string | null {
  if (ownIds.length === 0) return null
  const index = current === null ? -1 : ownIds.indexOf(current)
  if (index < 0) return delta > 0 ? ownIds[0] : ownIds[ownIds.length - 1]
  const next = index + delta
  return next < 0 || next >= ownIds.length ? null : ownIds[next]
}

/** Duration of a span in scale units, as `[zh, en]`. Points have no duration. */
function durationOf(units: number, scale: Scale): [string, string] {
  if (scale === 'month') return [`${units} 個月`, `${units} ${units === 1 ? 'month' : 'months'}`]
  if (scale === 'quarter') return [`${units} 季`, `${units} ${units === 1 ? 'quarter' : 'quarters'}`]
  return [`${units} 年`, `${units} ${units === 1 ? 'year' : 'years'}`]
}

/** The tooltip text for a span, as `[zh, en]`, for example 「Y417-03 → Y418-01 · 10 個月」. */
export function describeSpan(span: Span, scale: Scale): [string, string] {
  const from = formatDate(span.start)
  if (!span.end) return [from, from]
  const [zh, en] = durationOf(unitOf(span.end, scale) - unitOf(span.start, scale), scale)
  const to = formatDate(span.end)
  return [`${from} → ${to} · ${zh}`, `${from} → ${to} · ${en}`]
}
