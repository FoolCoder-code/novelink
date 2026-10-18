import type { EventDate, Precision } from '@/api/timeline'
import { formatDate } from './date'

/**
 * Scale units, coarse to fine. Every scale spaces its ticks `TICK_PX` apart, so the grid keeps one size and the
 * scale only sets zoom. Day and hour use the axis's uniform 31-day months and 24-hour days until rulesets land.
 */
export type Scale = 'hour' | 'day' | 'month' | 'quarter' | 'year'

export const SCALES: readonly Scale[] = ['hour', 'day', 'month', 'quarter', 'year']

export const TICK_PX = 120

/** Zoom multiplies the tick spacing. The default is the first level at 1. */
export const ZOOM_LEVELS = [0.5, 0.75, 1, 1.5, 2] as const

/** Matches the placement in `date.ts`: every month spans 31 days. */
const MONTHS_PER_YEAR = 12
const DAYS_PER_MONTH = 31
const HOURS_PER_DAY = 24
const DAYS_PER_YEAR = MONTHS_PER_YEAR * DAYS_PER_MONTH

const TICKS_PER_YEAR: Record<Scale, number> = {
  year: 1,
  quarter: 4,
  month: MONTHS_PER_YEAR,
  day: DAYS_PER_YEAR,
  hour: DAYS_PER_YEAR * HOURS_PER_DAY,
}
const EPSILON = 1e-9

/** The visible part of an axis: its bounds and how many years fit in the viewport. */
export interface AxisSpan {
  from: number
  to: number
  viewYears: number
}

export function ticksPerYear(scale: Scale): number {
  return TICKS_PER_YEAR[scale]
}

export function pxPerYear(scale: Scale): number {
  return TICK_PX * TICKS_PER_YEAR[scale]
}

/** Calendar fields of the unit `index` ticks into `year`. Fields finer than the scale stay null. */
function fieldsOf(scale: Scale, year: number, index: number): EventDate {
  if (scale === 'year') return { year, month: null, day: null, hour: null }
  if (scale === 'month' || scale === 'quarter') {
    return { year, month: index * (MONTHS_PER_YEAR / TICKS_PER_YEAR[scale]) + 1, day: null, hour: null }
  }
  const dayIndex = scale === 'hour' ? Math.floor(index / HOURS_PER_DAY) : index
  const hour = scale === 'hour' ? index % HOURS_PER_DAY : null
  return { year, month: Math.floor(dayIndex / DAYS_PER_MONTH) + 1, day: (dayIndex % DAYS_PER_MONTH) + 1, hour }
}

/** Label of the tick that sits `index` ticks into `year`. */
export function tickLabel(scale: Scale, year: number, index: number): string {
  if (scale === 'quarter') return `Y${year} Q${index + 1}`
  return formatDate(fieldsOf(scale, year, index))
}

/** Index of the scale unit that contains `position`, counted from year 0. */
export function unitIndex(position: number, scale: Scale): number {
  return Math.floor(position * TICKS_PER_YEAR[scale] + EPSILON)
}

/** Start of the scale unit that contains `position`, as a date at that unit's precision. */
export function snapToUnit(position: number, scale: Scale): EventDate {
  const per = TICKS_PER_YEAR[scale]
  const tick = unitIndex(position, scale)
  const year = Math.floor(tick / per)
  return fieldsOf(scale, year, tick - year * per)
}

export function precisionOf(scale: Scale): Precision {
  if (scale === 'year') return 'year'
  if (scale === 'day') return 'day'
  if (scale === 'hour') return 'hour'
  return 'month'
}

/**
 * Snapped range between two axis positions. `units` counts the boundaries it crosses, which is the width the
 * layout draws for the stored start and end. A span inside one unit has no width and becomes a point (`end` null).
 */
export function rangeOf(a: number, b: number, scale: Scale): { start: EventDate; end: EventDate | null; units: number } {
  const lo = Math.min(a, b)
  const hi = Math.max(a, b)
  const units = unitIndex(hi, scale) - unitIndex(lo, scale)
  return { start: snapToUnit(lo, scale), end: units > 0 ? snapToUnit(hi, scale) : null, units }
}

export function unitName(scale: Scale): [string, string] {
  if (scale === 'hour') return ['時', 'hour']
  if (scale === 'day') return ['日', 'day']
  if (scale === 'month') return ['月', 'month']
  if (scale === 'quarter') return ['季', 'quarter']
  return ['年', 'year']
}

/** Keeps the visible left edge `start` inside the axis, so the window never shows past either bound. */
export function clampStart(start: number, span: AxisSpan): number {
  const latest = Math.max(span.from, span.to - span.viewYears)
  return Math.min(latest, Math.max(span.from, start))
}

/** Moves the visible left edge by whole scale units (negative goes back), clamped to the axis. */
export function stepStart(start: number, units: number, scale: Scale, span: AxisSpan): number {
  return clampStart(start + units / TICKS_PER_YEAR[scale], span)
}
