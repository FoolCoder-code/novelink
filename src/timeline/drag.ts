import type { Event, EventDate, EventInput, EffectiveEvent, Precision } from '@/api/timeline'
import type { Ruleset } from '@/db/calendar'
import {
  compareDates,
  dateAtIndex,
  endEdge,
  finerPrecision,
  finestPrecision,
  formatDate,
  indexAt,
  lastIncluded,
  ordinal,
  precisionFits,
} from './date'
import { draftFromEvent, emptyDraft, toDate, type EventDraft, type EventField, type PanelField, type SavePlan } from './draft'
import { daysIn, GREGORIAN } from './rulesetMath'
import { precisionOf, unitIndex, unitOfDate, unitStart, type Scale } from './scale'

/** Pointer travel below this many pixels is a click, not a drag. */
export const DRAG_THRESHOLD_PX = 4
/** Largest year a drag may reach. Matches the year bounds of the event form. */
export const MAX_YEAR = 99_999
/** The scale a create drag snaps to. Hour stays hour. */
const FINER_SCALE: Record<Scale, Scale> = { year: 'month', month: 'day', day: 'hour', hour: 'hour' }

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
  /** The event's precision, which says how much of its end date the range includes. */
  precision: Precision | null
}

export interface DragResult {
  span: Span
  laneId: string | null
  changed: boolean
  /** Whether the drag moved the dates. A lane-only change keeps the origin span as it is stored. */
  datesChanged: boolean
  /** The precision the span's end is stored in, which is the one to save it with. */
  precision: Precision
}

/** Lowers a day that its month does not have. A month past the ruleset's last counts as the last month. */
function clampDayOn(date: EventDate, ruleset: Ruleset): EventDate {
  if (date.month === null || date.day === null) return date
  const slot = Math.min(Math.max(date.month - 1, 0), ruleset.months.length - 1)
  return { ...date, day: Math.min(date.day, daysIn(ruleset, slot, date.year)) }
}

/**
 * The start of scale unit `unit` as a complete date. Units finer than the scale take their first value, or the
 * matching field of `fine` when one is given. The day is clamped to the length of its month on `ruleset`.
 */
export function dateAtUnit(unit: number, scale: Scale, fine: EventDate | null = null, ruleset: Ruleset = GREGORIAN): EventDate {
  const start = unitStart(unit, scale, ruleset)
  const day = fine?.day ?? 1
  const hour = fine?.hour ?? 0
  if (scale === 'year') return clampDayOn({ year: start.year, month: fine?.month ?? 1, day, hour }, ruleset)
  if (scale === 'month') return clampDayOn({ year: start.year, month: start.month, day, hour }, ruleset)
  if (scale === 'day') return { ...start, hour }
  return start
}

/** The unit `unit` itself, or the nearest unit in direction `step` whose date keeps that unit (skips Feb 29-31 and the like). */
function validUnit(unit: number, scale: Scale, step: 1 | -1, fine: EventDate | null, ruleset: Ruleset): number {
  let next = unit
  while (unitOfDate(dateAtUnit(next, scale, fine, ruleset), scale, ruleset) !== next) next += step
  return next
}

/** A date with its finer units filled in. Its own finer values are kept, so only the nulls change. */
function complete(date: EventDate, scale: Scale, ruleset: Ruleset): EventDate {
  return dateAtUnit(unitOfDate(date, scale, ruleset), scale, date, ruleset)
}

function completeSpan(span: Span, scale: Scale, ruleset: Ruleset): Span {
  return { start: complete(span.start, scale, ruleset), end: span.end && complete(span.end, scale, ruleset) }
}

/** Moves a date by whole scale units. Pointer drags fill the finer units unless `keepFine` is set. */
export function shiftDate(date: EventDate, units: number, scale: Scale, keepFine = false, ruleset: Ruleset = GREGORIAN): EventDate {
  return dateAtUnit(unitOfDate(date, scale, ruleset) + units, scale, keepFine ? date : null, ruleset)
}

/**
 * The end that keeps `origin`'s duration from `start`. The duration counts in `unit`, the event's precision, or
 * without one in the finer precision of the two dates.
 */
export function endAfter(origin: Span, start: EventDate, ruleset: Ruleset = GREGORIAN, unit?: Precision): EventDate | null {
  if (origin.end === null) return null
  const precision = unit ?? finerPrecision(finestPrecision(origin.start), finestPrecision(origin.end))
  const duration = indexAt(origin.end, precision, ruleset) - indexAt(origin.start, precision, ruleset)
  return dateAtIndex(indexAt(start, precision, ruleset) + duration, precision, ruleset)
}

/** Moves a span by whole scale units. The start moves first, then the end keeps the original duration from it, counted in `unit`. */
export function shiftSpan(span: Span, units: number, scale: Scale, keepFine = false, ruleset: Ruleset = GREGORIAN, unit?: Precision): Span {
  const start = shiftDate(span.start, units, scale, keepFine, ruleset)
  return { start, end: endAfter(span, start, ruleset, unit) }
}

/** A span's precision: the event's, or without one the finer precision of its two dates. */
function spanPrecision(span: Span, precision: Precision | null): Precision {
  if (precision) return precision
  return span.end ? finerPrecision(finestPrecision(span.start), finestPrecision(span.end)) : finestPrecision(span.start)
}

/**
 * The precision a drag or a key step stores: the finer of the event's and the view's. Dates then land on the
 * view's units, and an hour event moved at year scale stays an hour event instead of growing to a year.
 */
export function dragPrecision(span: Span, current: Precision | null, scale: Scale): Precision {
  return finerPrecision(spanPrecision(span, current), precisionOf(scale))
}

/** The span with its end as the edge where it stops on the axis. Drags snap edges, not stored ends. */
function toEdges(span: Span, precision: Precision | null, ruleset: Ruleset): Span {
  return { start: span.start, end: span.end && endEdge(span.end, precision, ruleset) }
}

/**
 * The stored span for a span of edges: its end is the last whole unit of `precision` before the edge. An edge on
 * the start keeps the start's unit, the shortest a range can be. An edge before the start stays before it, for
 * the caller to refuse.
 */
function fromEdges(span: Span, precision: Precision, ruleset: Ruleset, shortest = true): Span {
  if (span.end === null) return span
  const first = indexAt(span.start, precision, ruleset)
  if (shortest && indexAt(span.end, precision, ruleset) === first) return { start: span.start, end: dateAtIndex(first, precision, ruleset) }
  return { start: span.start, end: lastIncluded(span.end, precision, ruleset) }
}

/** The range a point becomes when its border is dragged: from the point to the pointer's unit, in order. */
function pointRange(point: EventDate, units: number, scale: Scale, keepFine: boolean, ruleset: Ruleset): Span {
  const own = complete(point, scale, ruleset)
  const target = dateAtUnit(unitOfDate(point, scale, ruleset) + units, scale, keepFine ? point : null, ruleset)
  return compareDates(target, own) < 0 ? { start: target, end: own } : { start: own, end: target }
}

/** Whether every year of the span lies within the range a drag may reach. */
function inYearRange(span: Span): boolean {
  return [span.start.year, span.end?.year ?? 0].every((year) => Math.abs(year) <= MAX_YEAR)
}

/**
 * The largest magnitude up to `units`, with its sign, for which `fits` holds. Spans only move further out as the
 * pointer does, so a binary search finds the limit.
 */
function clampUnits(units: number, fits: (candidate: number) => boolean): number {
  if (fits(units)) return units
  const sign = Math.sign(units)
  let fitting = 0
  let failing = Math.abs(units)
  while (failing - fitting > 1) {
    const middle = Math.floor((fitting + failing) / 2)
    if (fits(sign * middle)) fitting = middle
    else failing = middle
  }
  return sign * fitting
}

/** The span of edges that `units` whole scale units of pointer travel give, before the years are clamped. */
function spanAt(kind: DragKind, origin: Span, units: number, scale: Scale, keepFine: boolean, ruleset: Ruleset, unit: Precision): Span {
  if (units === 0) return completeSpan(origin, scale, ruleset)
  if (kind === 'move') return shiftSpan(origin, units, scale, keepFine, ruleset, unit)
  if (origin.end === null) return pointRange(origin.start, units, scale, keepFine, ruleset)
  const edge = kind === 'start' ? origin.start : origin.end
  const snapped = dateAtUnit(unitOfDate(edge, scale, ruleset) + units, scale, keepFine ? edge : null, ruleset)
  return kind === 'start'
    ? { start: snapped, end: complete(origin.end, scale, ruleset) }
    : { start: complete(origin.start, scale, ruleset), end: snapped }
}

/**
 * The span a pointer offset of `dx` pixels gives. A move shifts the start by the nearest whole number of units and
 * keeps the duration. A border drag snaps its edge to the nearest unit boundary. A point's border makes a range.
 * Either way the years stop at MAX_YEAR, so the result is always one the backend stores.
 */
export function candidateSpan(
  kind: DragKind,
  origin: Span,
  dx: number,
  axis: DragAxis,
  keepFine = false,
  ruleset: Ruleset = GREGORIAN,
  precision: Precision | null = null,
): Span {
  const { scale } = axis
  // The stored end includes its last unit; the drag works on the edge where the bar stops, then stores it back.
  const unit = dragPrecision(origin, precision, scale)
  const edges = toEdges(origin, precision, ruleset)
  const anchor = kind === 'end' && edges.end ? edges.end : edges.start
  const units = unitsTravelled(anchor, dx, axis, ruleset)
  const at = (candidate: number) => fromEdges(spanAt(kind, edges, candidate, scale, keepFine, ruleset, unit), unit, ruleset)
  return at(clampUnits(units, (candidate) => inYearRange(at(candidate))))
}

/**
 * Whole units from the anchor's unit to the pointer, on the exact calendar. The pointer's travel is added to the
 * anchor's unit start, and the target snaps to the nearer unit start, so a click never moves.
 */
function unitsTravelled(anchor: EventDate, dx: number, axis: DragAxis, ruleset: Ruleset): number {
  const { scale } = axis
  const base = unitOfDate(anchor, scale, ruleset)
  const target = ordinal(unitStart(base, scale, ruleset), ruleset) + dx / axis.pxPerYear
  const below = unitIndex(target, scale, ruleset)
  const belowDistance = target - ordinal(unitStart(below, scale, ruleset), ruleset)
  const aboveDistance = ordinal(unitStart(below + 1, scale, ruleset), ruleset) - target
  return (belowDistance <= aboveDistance ? below : below + 1) - base
}

/** The unit a new event snaps to when created by dragging: one scale finer, or the view's own while `keepScale` is held. */
export function createSnapScale(scale: Scale, keepScale: boolean): Scale {
  return keepScale ? scale : FINER_SCALE[scale]
}

/** The complete date a scheduled event takes when dropped at `position` on the axis. It matches a drag's date. */
export function scheduleDate(position: number, scale: Scale, ruleset: Ruleset = GREGORIAN): EventDate {
  return dateAtUnit(unitIndex(position, scale, ruleset), scale, null, ruleset)
}

/** Keeps a pointer x inside the visible window, so a drag cannot leave the data the window shows. */
export function clampToViewport(x: number, left: number, right: number): number {
  return Math.min(Math.max(x, left), right)
}

/** Runs at most one write per key at a time. A caller that finds its key busy gets null and writes nothing. */
export function createKeyedGate() {
  const busy = new Set<string>()
  return {
    busy: (key: string) => busy.has(key),
    async run<T>(key: string, write: () => Promise<T>): Promise<T | null> {
      if (busy.has(key)) return null
      busy.add(key)
      try {
        return await write()
      } finally {
        busy.delete(key)
      }
    },
  }
}

/** A keyboard step by whole units. Finer units are kept, and steps skip the units that have no valid date. */
function stepDate(date: EventDate, units: number, scale: Scale, ruleset: Ruleset): EventDate {
  const unit = validUnit(unitOfDate(date, scale, ruleset) + units, scale, units > 0 ? 1 : -1, date, ruleset)
  return dateAtUnit(unit, scale, date, ruleset)
}

/**
 * The span a keyboard step gives. Moves shift by whole units. End steps snap the edge where the range stops to
 * the unit it lands in. The result is stored in `dragPrecision`'s precision for the step.
 */
export function keyboardSpan(
  kind: 'move' | 'end',
  origin: Span,
  units: number,
  scale: Scale,
  ruleset: Ruleset = GREGORIAN,
  precision: Precision | null = null,
): Span {
  const unit = dragPrecision(origin, precision, scale)
  const edges = toEdges(origin, precision, ruleset)
  if (kind === 'move') {
    const start = stepDate(origin.start, units, scale, ruleset)
    return fromEdges({ start, end: endAfter(edges, start, ruleset, unit) }, unit, ruleset)
  }
  if (edges.end === null) return completeSpan(origin, scale, ruleset)
  const step = validUnit(unitOfDate(edges.end, scale, ruleset) + units, scale, units > 0 ? 1 : -1, null, ruleset)
  // A step that would leave no time at all is refused like one past the start, so a one-unit range stays as it is.
  return fromEdges({ start: complete(origin.start, scale, ruleset), end: dateAtUnit(step, scale, null, ruleset) }, unit, ruleset, false)
}

export function sameSpan(a: Span, b: Span): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/**
 * Whether two spans cover the same scale units, each end read in its own precision, so a span stored in another
 * precision but stopping at the same place counts as the same. Finer fields do not count.
 */
function sameUnits(a: Span, aPrecision: Precision | null, b: Span, bPrecision: Precision | null, scale: Scale, ruleset: Ruleset): boolean {
  const endUnit = (span: Span, precision: Precision | null) => (span.end ? unitOfDate(endEdge(span.end, precision, ruleset), scale, ruleset) : null)
  return unitOfDate(a.start, scale, ruleset) === unitOfDate(b.start, scale, ruleset) && endUnit(a, aPrecision) === endUnit(b, bPrecision)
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
  precision: Precision | null = null,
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
    precision,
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
export function dragResult(state: DragState, axis: DragAxis, ruleset: Ruleset = GREGORIAN): DragResult {
  const kept = keptPrecision(state.precision, state.origin.start, axis.scale)
  const origin = { span: state.origin, laneId: state.originLaneId, changed: false, datesChanged: false, precision: kept }
  if (state.cancelled || !state.moved) return origin
  const dragged = candidateSpan(state.kind, state.origin, state.x - state.originX, axis, state.keepFine, ruleset, state.precision)
  const unit = dragPrecision(state.origin, state.precision, axis.scale)
  const datesChanged = !sameUnits(dragged, unit, state.origin, state.precision, axis.scale, ruleset)
  const laneChanged = state.laneId !== state.originLaneId
  return {
    span: datesChanged ? dragged : state.origin,
    laneId: state.laneId,
    changed: datesChanged || laneChanged,
    datesChanged,
    precision: datesChanged ? unit : kept,
  }
}

/** The span a draft holds, or null while its start is unscheduled. */
export function draftSpan(draft: EventDraft): Span | null {
  const start = toDate(draft.start)
  return start && { start, end: toDate(draft.end) }
}

/** A range whose end falls before its start ends at the start, as the date picker does. */
export function clampDraftSpan(span: Span): Span {
  return span.end && compareDates(span.end, span.start) < 0 ? { start: span.start, end: { ...span.start } } : span
}

/** What a draft drag would leave. It snaps one unit finer than the view, or to the view's unit while `keepFine` is held. */
export function draftDragResult(state: DragState, axis: DragAxis, ruleset: Ruleset = GREGORIAN): DragResult {
  const snap = { ...axis, scale: createSnapScale(axis.scale, state.keepFine) }
  const kept = keptPrecision(state.precision, state.origin.start, snap.scale)
  const origin = { span: state.origin, laneId: state.originLaneId, changed: false, datesChanged: false, precision: kept }
  if (state.cancelled || !state.moved) return origin
  const dragged = clampDraftSpan(candidateSpan(state.kind, state.origin, state.x - state.originX, snap, false, ruleset, state.precision))
  const unit = dragPrecision(state.origin, state.precision, snap.scale)
  const datesChanged = !sameUnits(dragged, unit, state.origin, state.precision, snap.scale, ruleset)
  const precision = datesChanged ? unit : kept
  return { span: datesChanged ? dragged : state.origin, laneId: state.originLaneId, changed: datesChanged, datesChanged, precision }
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


/** The draft a span would save. The event's title carries over. Call `draftIssue` on the result. */
export function draftForSpan(event: Event, span: Span, laneId: string | null, precision: Precision): EventDraft {
  const draft = draftFromEvent(event)
  draft.start = { ...span.start }
  draft.end = span.end ? { ...span.end } : emptyDraft().start
  draft.precision = precision
  draft.laneId = laneId
  return draft
}

const DATE_FIELDS: PanelField[] = ['start', 'end', 'precision']

/** Own events update in place. Inherited events set the dates when either changed, and the lane when it changed, in one plan. */
export function planDragSave(event: EffectiveEvent, input: EventInput): SavePlan {
  if (event.source === 'own') return { kind: 'update', id: event.event.id, input }
  const changed = (field: PanelField) => JSON.stringify(input[field]) !== JSON.stringify(event.event[field])
  const fields: PanelField[] = DATE_FIELDS.some(changed) ? [...DATE_FIELDS] : []
  if (changed('laneId')) fields.push('laneId')
  const set: Partial<Record<EventField, unknown>> = {}
  for (const field of fields) set[field] = input[field]
  return { kind: 'override', groupEventId: event.event.id, set, clear: [] }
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
  year: { zh: '年', en: ['year', 'years'] },
}

/** Duration of a span in scale units, as `[zh, en]`. */
function durationOf(units: number, scale: Scale): [string, string] {
  const { zh, en } = DURATION_WORDS[scale]
  return [`${units} ${zh}`, `${units} ${units === 1 ? en[0] : en[1]}`]
}

/** A signed step in scale units, as `[zh, en]`, for example 「+1 個月」 or 「−2 days」. */
export function deltaText(units: number, scale: Scale): [string, string] {
  const sign = units < 0 ? '−' : '+'
  const [zh, en] = durationOf(Math.abs(units), scale)
  return [`${sign}${zh}`, `${sign}${en}`]
}

/** The tooltip text for a span, as `[zh, en]`, for example 「Y417-03 → Y418-01 · 10 個月」. Points have no duration. */
export function describeSpan(span: Span, scale: Scale, ruleset: Ruleset = GREGORIAN, precision: Precision | null = null): [string, string] {
  const shown = (date: EventDate) => formatDate(date, precisionOf(scale))
  const from = shown(span.start)
  if (!span.end) return [from, from]
  // The end is the last unit included, so the count runs to where the range stops.
  const units = unitOfDate(endEdge(span.end, precision, ruleset), scale, ruleset) - unitOfDate(span.start, scale, ruleset)
  const [zh, en] = durationOf(units, scale)
  const to = shown(span.end)
  return [`${from} → ${to} · ${zh}`, `${from} → ${to} · ${en}`]
}
