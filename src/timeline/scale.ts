import type { EventDate, Precision } from '@/api/timeline'
import { dateAtIndex, dateAtPosition, formatDate, indexAt, truncateTo } from './date'

/**
 * Scale units, coarse to fine. Every scale spaces its ticks `TICK_PX` apart, so the grid keeps one size and the
 * scale only sets zoom. Ticks sit on Gregorian unit starts; the per-year counts are averages.
 */
export type Scale = 'hour' | 'day' | 'month' | 'quarter' | 'year'

export const SCALES: readonly Scale[] = ['hour', 'day', 'month', 'quarter', 'year']

export const TICK_PX = 120

/** Zoom multiplies the tick spacing. The default is the first level at 1. */
export const ZOOM_LEVELS = [0.5, 0.75, 1, 1.5, 2] as const

/** Matches the placement in `date.ts`: every month spans 31 days. */
const MONTHS_PER_YEAR = 12
const HOURS_PER_DAY = 24
/** Average Gregorian year in days (400 years hold 146097 days). */
const DAYS_PER_YEAR = 146097 / 400

const TICKS_PER_YEAR: Record<Scale, number> = {
  year: 1,
  quarter: 4,
  month: MONTHS_PER_YEAR,
  day: DAYS_PER_YEAR,
  hour: DAYS_PER_YEAR * HOURS_PER_DAY,
}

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

/** Label of the tick that starts at `date`, which is a unit start from `unitStart`. */
export function tickLabel(scale: Scale, date: EventDate): string {
  if (scale === 'quarter') return `Y${date.year} Q${Math.floor(((date.month ?? 1) - 1) / 3) + 1}`
  return formatDate(date, precisionOf(scale))
}

/** Index of the scale unit that contains `position`, counted from year 0. */
export function unitIndex(position: number, scale: Scale): number {
  return unitOfDate(dateAtPosition(position), scale)
}

/** Index of the scale unit that holds the start of `date`, counted from year 0. Missing fields count as the first unit. */
export function unitOfDate(date: EventDate, scale: Scale): number {
  if (scale === 'quarter') return Math.floor(indexAt(date, 'month') / 3)
  return indexAt(date, precisionOf(scale))
}

/** Start of the scale unit with `index` from `unitIndex`, as a date at that unit's precision. */
export function unitStart(index: number, scale: Scale): EventDate {
  const precision = precisionOf(scale)
  return truncateTo(dateAtIndex(scale === 'quarter' ? index * 3 : index, precision), precision)
}

/** Start of the scale unit that contains `position`, as a date at that unit's precision. */
export function snapToUnit(position: number, scale: Scale): EventDate {
  return unitStart(unitIndex(position, scale), scale)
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
