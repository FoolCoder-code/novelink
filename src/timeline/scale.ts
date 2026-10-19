import type { EventDate, Precision } from '@/api/timeline'
import type { Ruleset } from '@/db/calendar'
import { dateAtIndex, dateAtPosition, formatDate, indexAt, ordinal, truncateTo } from './date'
import { GREGORIAN, unitsPerYear } from './rulesetMath'

/**
 * Scale units, coarse to fine. Every scale spaces its ticks `TICK_PX` apart, so the grid keeps one size and the
 * scale only sets zoom. Each function takes the calendar's ruleset and defaults to Gregorian, where the per-year counts are averages.
 */
export type Scale = 'hour' | 'day' | 'month' | 'quarter' | 'year'

export const SCALES: readonly Scale[] = ['hour', 'day', 'month', 'quarter', 'year']

export const TICK_PX = 120

/** Zoom multiplies the tick spacing. The default is the first level at 1. */
export const ZOOM_LEVELS = [0.5, 0.75, 1, 1.5, 2] as const

/** The visible part of an axis: its bounds and how many years fit in the viewport. */
export interface AxisSpan {
  from: number
  to: number
  viewYears: number
}

/** A quarter is three months, so a calendar whose year has another month count gets month units at that scale. */
function resolveScale(scale: Scale, ruleset: Ruleset): Scale {
  return scale === 'quarter' && ruleset.months.length !== 12 ? 'month' : scale
}

export function ticksPerYearOn(scale: Scale, ruleset: Ruleset): number {
  return unitsPerYear(ruleset)[resolveScale(scale, ruleset)]
}

export function ticksPerYear(scale: Scale): number {
  return ticksPerYearOn(scale, GREGORIAN)
}

export function pxPerYear(scale: Scale, ruleset: Ruleset = GREGORIAN): number {
  return TICK_PX * ticksPerYearOn(scale, ruleset)
}

/** Label of the tick that starts at `date`, which is a unit start from `unitStart`. */
export function tickLabel(scale: Scale, date: EventDate, ruleset: Ruleset = GREGORIAN): string {
  if (resolveScale(scale, ruleset) === 'quarter') return `Y${date.year} Q${Math.floor(((date.month ?? 1) - 1) / 3) + 1}`
  return formatDate(date, precisionOf(scale))
}

/** Index of the scale unit that contains `position` on `ruleset`, counted from year 0. */
export function unitIndex(position: number, scale: Scale, ruleset: Ruleset = GREGORIAN): number {
  return unitOfDate(dateAtPosition(position, ruleset), scale, ruleset)
}

/** Index of the scale unit that holds the start of `date`, counted from year 0. Missing fields count as the first unit. */
export function unitOfDate(date: EventDate, scale: Scale, ruleset: Ruleset = GREGORIAN): number {
  const resolved = resolveScale(scale, ruleset)
  if (resolved === 'quarter') return Math.floor(indexAt(date, 'month', ruleset) / 3)
  return indexAt(date, precisionOf(resolved), ruleset)
}

/** Start of the scale unit with `index` from `unitIndex`, as a date at that unit's precision. */
export function unitStart(index: number, scale: Scale, ruleset: Ruleset = GREGORIAN): EventDate {
  const resolved = resolveScale(scale, ruleset)
  const precision = precisionOf(resolved)
  return truncateTo(dateAtIndex(resolved === 'quarter' ? index * 3 : index, precision, ruleset), precision)
}

/** Start of the scale unit that contains `position`, as a date at that unit's precision. */
export function snapToUnit(position: number, scale: Scale, ruleset: Ruleset = GREGORIAN): EventDate {
  return unitStart(unitIndex(position, scale, ruleset), scale, ruleset)
}

/** Ticks for every unit from `from` to `to`, each at its unit start. */
export function ticksBetween(
  from: number,
  to: number,
  scale: Scale,
  ruleset: Ruleset = GREGORIAN,
): { position: number; label: string }[] {
  const first = unitIndex(from, scale, ruleset)
  return Array.from({ length: unitIndex(to, scale, ruleset) - first + 1 }, (_, i) => {
    const date = unitStart(first + i, scale, ruleset)
    return { position: ordinal(date, ruleset), label: tickLabel(scale, date, ruleset) }
  })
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
export function rangeOf(
  a: number,
  b: number,
  scale: Scale,
  ruleset: Ruleset = GREGORIAN,
): { start: EventDate; end: EventDate | null; units: number } {
  const lo = Math.min(a, b)
  const hi = Math.max(a, b)
  const units = unitIndex(hi, scale, ruleset) - unitIndex(lo, scale, ruleset)
  return { start: snapToUnit(lo, scale, ruleset), end: units > 0 ? snapToUnit(hi, scale, ruleset) : null, units }
}

export function unitName(scale: Scale): [string, string] {
  if (scale === 'hour') return ['時', 'hour']
  if (scale === 'day') return ['日', 'day']
  if (scale === 'month') return ['月', 'month']
  if (scale === 'quarter') return ['季', 'quarter']
  return ['年', 'year']
}

/** Technical bound of every axis, in years. Navigation never reaches past it. */
export const AXIS_LIMIT = 100_000

/** The axis span of a window `viewYears` wide, bounded by `AXIS_LIMIT` rather than by the events. */
export function limitSpan(viewYears: number): AxisSpan {
  return { from: -AXIS_LIMIT, to: AXIS_LIMIT, viewYears }
}

/** Keeps the visible left edge `start` inside the axis, so the window never shows past either bound. */
export function clampStart(start: number, span: AxisSpan): number {
  const latest = Math.max(span.from, span.to - span.viewYears)
  return Math.min(latest, Math.max(span.from, start))
}

/** Moves the visible left edge by whole scale units (negative goes back), clamped to the axis. */
export function stepStart(start: number, units: number, scale: Scale, span: AxisSpan, ruleset: Ruleset = GREGORIAN): number {
  return clampStart(start + units / ticksPerYearOn(scale, ruleset), span)
}
