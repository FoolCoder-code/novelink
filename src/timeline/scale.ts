import type { EventDate, Precision } from '@/api/timeline'

/**
 * Week and day scales are left out: they need weekday and month-length rules, and the calendar is still open.
 * Every scale spaces its ticks `TICK_PX` apart, so the grid keeps one size and the scale only sets zoom.
 */
export type Scale = 'month' | 'quarter' | 'year'

export const SCALES: readonly Scale[] = ['month', 'quarter', 'year']

export const TICK_PX = 120

/** Zoom multiplies the tick spacing. The default is the first level at 1. */
export const ZOOM_LEVELS = [0.5, 0.75, 1, 1.5, 2] as const

const TICKS_PER_YEAR: Record<Scale, number> = { month: 12, quarter: 4, year: 1 }
const EPSILON = 1e-9

export function ticksPerYear(scale: Scale): number {
  return TICKS_PER_YEAR[scale]
}

export function pxPerYear(scale: Scale): number {
  return TICK_PX * TICKS_PER_YEAR[scale]
}

/** Label of the tick that sits `index` ticks into `year`. */
export function tickLabel(scale: Scale, year: number, index: number): string {
  if (scale === 'year') return `Y${year}`
  if (scale === 'quarter') return `Y${year} Q${index + 1}`
  return `Y${year}-${String(index + 1).padStart(2, '0')}`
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
  const index = tick - year * per
  return { year, month: scale === 'year' ? null : index * (12 / per) + 1, day: null, hour: null }
}

export function precisionOf(scale: Scale): Precision {
  return scale === 'year' ? 'year' : 'month'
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
  if (scale === 'month') return ['月', 'month']
  if (scale === 'quarter') return ['季', 'quarter']
  return ['年', 'year']
}
