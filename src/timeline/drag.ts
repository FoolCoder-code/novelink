import type { Event, EventDate, EventInput, EffectiveEvent, Precision } from '@/api/timeline'
import { clampDay, compareDates, DAYS_PER_MONTH, formatDate, precisionFits } from './date'
import { draftFromEvent, emptyDraft, type EventDraft, type EventField, type SavePlan } from './draft'
import { precisionOf, ticksPerYear, type Scale } from './scale'

/** Pointer travel below this many pixels is a click, not a drag. */
export const DRAG_THRESHOLD_PX = 4
/** Largest year a drag may reach. Matches the year bounds of the event form. */
export const MAX_YEAR = 99_999

const HOURS_PER_DAY = 24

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
  /** Whether the keep-finer modifier is held. A held modifier keeps the origin's finer units. */
  keepFine: boolean
}

export interface DragResult {
  span: Span
  laneId: string | null
  changed: boolean
  /** Whether the drag moved the dates. A lane-only change keeps the origin span as it is stored. */
  datesChanged: boolean
}

/** Width of one scale unit in pixels, at the current zoom. */
export function unitPx(axis: DragAxis): number {
  return axis.pxPerYear / ticksPerYear(axis.scale)
}

/** Index of the scale unit that holds the date's start, counted from year 0. Missing fields count as the first unit. */
export function unitOf(date: EventDate, scale: Scale): number {
  const monthIndex = (date.month ?? 1) - 1
  const dayIndex = monthIndex * DAYS_PER_MONTH + (date.day ?? 1) - 1
  const indexInYear = {
    year: 0,
    quarter: Math.floor(monthIndex / 3),
    month: monthIndex,
    day: dayIndex,
    hour: dayIndex * HOURS_PER_DAY + (date.hour ?? 0),
  }[scale]
  return date.year * ticksPerYear(scale) + indexInYear
}

/**
 * The start of scale unit `unit` as a complete date. Units finer than the scale take their first value, or the
 * matching field of `fine` when one is given. The day is clamped to the Gregorian length of its month.
 */
export function dateAtUnit(unit: number, scale: Scale, fine: EventDate | null = null): EventDate {
  const per = ticksPerYear(scale)
  const year = Math.floor(unit / per)
  const index = unit - year * per
  let month: number
  let day: number
  let hour: number
  if (scale === 'hour' || scale === 'day') {
    const dayIndex = scale === 'hour' ? Math.floor(index / HOURS_PER_DAY) : index
    month = Math.floor(dayIndex / DAYS_PER_MONTH) + 1
    day = (dayIndex % DAYS_PER_MONTH) + 1
    hour = scale === 'hour' ? index % HOURS_PER_DAY : (fine?.hour ?? 0)
  } else {
    const fineMonthOffset = ((fine?.month ?? 1) - 1) % 3
    month = { year: fine?.month ?? 1, quarter: index * 3 + 1 + fineMonthOffset, month: index + 1 }[scale]
    day = fine?.day ?? 1
    hour = fine?.hour ?? 0
  }
  return clampDay({ year, month, day, hour })
}

/** The unit `unit` itself, or the nearest unit in direction `step` whose date keeps that unit (skips Feb 29-31 and the like). */
function validUnit(unit: number, scale: Scale, step: 1 | -1, fine: EventDate | null): number {
  let next = unit
  while (unitOf(dateAtUnit(next, scale, fine), scale) !== next) next += step
  return next
}

/** A date with its finer units filled in. Its own finer values are kept, so only the nulls change. */
function complete(date: EventDate, scale: Scale): EventDate {
  return dateAtUnit(unitOf(date, scale), scale, date)
}

function completeSpan(span: Span, scale: Scale): Span {
  return { start: complete(span.start, scale), end: span.end && complete(span.end, scale) }
}

/** Moves a date by whole scale units. Pointer drags fill the finer units unless `keepFine` is set. */
export function shiftDate(date: EventDate, units: number, scale: Scale, keepFine = false): EventDate {
  return dateAtUnit(unitOf(date, scale) + units, scale, keepFine ? date : null)
}

export function shiftSpan(span: Span, units: number, scale: Scale, keepFine = false): Span {
  return {
    start: shiftDate(span.start, units, scale, keepFine),
    end: span.end && shiftDate(span.end, units, scale, keepFine),
  }
}

/**
 * The span a pointer offset of `dx` pixels gives. A move shifts both ends by the nearest whole number of units.
 * A border drag snaps its edge to the nearest unit boundary. A point cannot be resized.
 */
export function candidateSpan(kind: DragKind, origin: Span, dx: number, axis: DragAxis, keepFine = false): Span {
  const { scale } = axis
  const units = Math.round(dx / unitPx(axis))
  if (kind === 'move') return units === 0 ? completeSpan(origin, scale) : shiftSpan(origin, units, scale, keepFine)
  if (origin.end === null) return origin
  const edge = kind === 'start' ? origin.start : origin.end
  const target = unitOf(edge, scale) + units
  if (target === unitOf(edge, scale)) return completeSpan(origin, scale)
  const snapped = dateAtUnit(target, scale, keepFine ? edge : null)
  return kind === 'start'
    ? { start: snapped, end: complete(origin.end, scale) }
    : { start: complete(origin.start, scale), end: snapped }
}

/** A keyboard step by whole units. Finer units are kept, and steps skip the units that have no valid date. */
function stepDate(date: EventDate, units: number, scale: Scale): EventDate {
  const unit = validUnit(unitOf(date, scale) + units, scale, units > 0 ? 1 : -1, date)
  return dateAtUnit(unit, scale, date)
}

/** The span a keyboard step gives. Moves shift by whole units. End steps snap the end to the unit it lands in. */
export function keyboardSpan(kind: 'move' | 'end', origin: Span, units: number, scale: Scale): Span {
  if (kind === 'move') return { start: stepDate(origin.start, units, scale), end: origin.end && stepDate(origin.end, units, scale) }
  if (origin.end === null) return completeSpan(origin, scale)
  const unit = validUnit(unitOf(origin.end, scale) + units, scale, units > 0 ? 1 : -1, null)
  return { start: complete(origin.start, scale), end: dateAtUnit(unit, scale) }
}

export function sameSpan(a: Span, b: Span): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/** Whether two spans cover the same scale units. Finer fields do not count. */
function sameUnits(a: Span, b: Span, scale: Scale): boolean {
  const endUnit = (span: Span) => (span.end ? unitOf(span.end, scale) : null)
  return unitOf(a.start, scale) === unitOf(b.start, scale) && endUnit(a) === endUnit(b)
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
    keepFine: false,
  }
}

/** Records whether the keep-finer modifier is held now. Only a drag that has not been cancelled takes it. */
export function withKeepFine(state: DragState, held: boolean): DragState {
  if (state.cancelled || state.keepFine === held) return state
  return { ...state, keepFine: held }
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
  const origin = { span: state.origin, laneId: state.originLaneId, changed: false, datesChanged: false }
  if (state.cancelled || !state.moved) return origin
  const dragged = candidateSpan(state.kind, state.origin, state.x - state.originX, axis, state.keepFine)
  const datesChanged = !sameUnits(dragged, state.origin, axis.scale)
  const laneChanged = state.laneId !== state.originLaneId
  return {
    span: datesChanged ? dragged : state.origin,
    laneId: state.laneId,
    changed: datesChanged || laneChanged,
    datesChanged,
  }
}

/** Whether a span has a year the stored value can hold. Returns the message, or null. */
export function rangeIssue(span: Span): { zh: string; en: string } | null {
  const years = [span.start.year, span.end?.year ?? 0]
  if (years.some((year) => !Number.isSafeInteger(year) || Math.abs(year) > MAX_YEAR)) {
    return { zh: '年份超出可表示的範圍', en: 'Year is out of range' }
  }
  return null
}

/** The precision an edit keeps: the current one while the start still has its fields, else the scale's. */
export function keptPrecision(current: Precision | null, start: EventDate, scale: Scale): Precision {
  return current !== null && precisionFits(current, start) ? current : precisionOf(scale)
}

/** The precision a drag saves. Moved dates take the view's precision. A lane-only change keeps the event's own. */
export function savePrecision(result: DragResult, current: Precision | null, scale: Scale): Precision {
  return result.datesChanged ? precisionOf(scale) : keptPrecision(current, result.span.start, scale)
}

/** The draft a span would save. The event's title, places and people carry over. Call `draftIssue` on the result. */
export function draftForSpan(event: Event, span: Span, laneId: string | null, precision: Precision): EventDraft {
  const draft = draftFromEvent(event)
  draft.start = { ...span.start }
  draft.end = span.end ? { ...span.end } : emptyDraft().start
  draft.precision = precision
  draft.laneId = laneId
  return draft
}

const DATE_FIELDS: EventField[] = ['start', 'end', 'precision']

/**
 * The order of the date writes. The backend checks the whole event after each one, so a start past the stored end
 * goes after the end. Every other start goes first.
 */
function dateFieldOrder(stored: Event, input: EventInput): EventField[] {
  const startFirst = stored.end === null || input.start === null || compareDates(input.start, stored.end) <= 0
  return startFirst ? DATE_FIELDS : ['end', 'start', 'precision']
}

/** Own events update in place. Inherited events override the date group and the lane only when either changed. */
export function planDragSave(event: EffectiveEvent, input: EventInput): SavePlan {
  if (event.source === 'own') return { kind: 'update', id: event.event.id, input }
  const changed = (field: EventField) => JSON.stringify(input[field]) !== JSON.stringify(event.event[field])
  const fields: EventField[] = DATE_FIELDS.some(changed) ? dateFieldOrder(event.event, input) : []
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

const DURATION_WORDS: Record<Scale, { zh: string; en: [string, string] }> = {
  hour: { zh: '小時', en: ['hour', 'hours'] },
  day: { zh: '日', en: ['day', 'days'] },
  month: { zh: '個月', en: ['month', 'months'] },
  quarter: { zh: '季', en: ['quarter', 'quarters'] },
  year: { zh: '年', en: ['year', 'years'] },
}

/** Duration of a span in scale units, as `[zh, en]`. */
function durationOf(units: number, scale: Scale): [string, string] {
  const { zh, en } = DURATION_WORDS[scale]
  return [`${units} ${zh}`, `${units} ${units === 1 ? en[0] : en[1]}`]
}

/** The tooltip text for a span, as `[zh, en]`, for example 「Y417-03 → Y418-01 · 10 個月」. Points have no duration. */
export function describeSpan(span: Span, scale: Scale): [string, string] {
  const shown = (date: EventDate) => formatDate(date, precisionOf(scale))
  const from = shown(span.start)
  if (!span.end) return [from, from]
  const [zh, en] = durationOf(unitOf(span.end, scale) - unitOf(span.start, scale), scale)
  const to = shown(span.end)
  return [`${from} → ${to} · ${zh}`, `${from} → ${to} · ${en}`]
}
