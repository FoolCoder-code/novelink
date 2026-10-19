/** Ring slots, always 12. A calendar with fewer months repeats its list to fill them. */
export const WINDOW = 12
/** Maximum outward growth of the selected sector, px. */
export const FISH_MAX = 10
/** Months away from the selection at which the growth reaches 0. */
export const FISH_REACH = 3
/** Label opacity lost per month away from the selection. */
export const FADE_STEP = 0.2
/** Label opacity floor. */
export const FADE_MIN = 0.25
/** Largest year magnitude the picker accepts. */
export const YEAR_LIMIT = 99999

const wrap = (x: number, n: number) => ((x % n) + n) % n

export interface MonthSpec {
  name: string
  days: number
}

/** Month shown in a slot. The window starts at `windowStart` and runs forward through the month list. */
export function slotMonth(count: number, windowStart: number, slot: number): number {
  return (windowStart + slot) % count
}

/** One step through the ring. The window moves forward only, past the last slot of a list longer than the ring. */
export function stepSlot(count: number, windowStart: number, slot: number, delta: number): { windowStart: number; slot: number } {
  if (delta < 0) return { windowStart, slot: slot > 0 ? slot - 1 : WINDOW - 1 }
  if (slot < WINDOW - 1) return { windowStart, slot: slot + 1 }
  return count > WINDOW ? { windowStart: (windowStart + 1) % count, slot } : { windowStart, slot: 0 }
}

/** Window and slot that show a month. The window stays put when the month is already in it. */
export function placeMonth(count: number, windowStart: number, month: number): { windowStart: number; slot: number } {
  const offset = wrap(month - windowStart, count)
  return offset < WINDOW ? { windowStart, slot: offset } : { windowStart: month, slot: 0 }
}

/** +1 or -1 for the shorter way round the ring from one slot to another. */
export function slotDirection(from: number, to: number): number {
  return wrap(to - from, WINDOW) <= WINDOW / 2 ? 1 : -1
}

/** Cyclic distance between two slots. The seam is no distance at all. */
export function slotDistance(a: number, b: number): number {
  const d = Math.abs(a - b)
  return Math.min(d, WINDOW - d)
}

/** Extra outward growth of a sector at a given distance from the selection. */
export function fisheyeGrowth(dist: number): number {
  return Math.max(0, FISH_MAX * (1 - dist / FISH_REACH))
}

export function labelOpacity(dist: number): number {
  return Math.max(FADE_MIN, 1 - FADE_STEP * dist)
}

/** Clockwise fraction of a full turn from the top, for a pointer offset from the ring centre. */
export function ringFraction(dx: number, dy: number): number {
  return wrap((Math.atan2(dy, dx) + Math.PI / 2) / (2 * Math.PI), 1)
}

/** Slot under a fraction of a full turn. Every slot spans the same 360 / 12 degrees. */
export function slotAt(fraction: number): number {
  return Math.min(WINDOW - 1, Math.floor(fraction * WINDOW))
}

export function clampDay(day: number, daysInMonth: number): number {
  return Math.min(daysInMonth, Math.max(1, day))
}

export function stepMonth(index: number, delta: number, count: number): number {
  return wrap(index + delta, count)
}

export function clampYear(year: number): number {
  return Math.min(YEAR_LIMIT, Math.max(-YEAR_LIMIT, year))
}

export function jumpYear(year: number, delta: number): number {
  return clampYear(year + delta)
}

/** A whole year typed by the user, or null when the text is not one. */
export function parseYear(text: string): number | null {
  return /^-?\d{1,5}$/.test(text.trim()) ? Number(text.trim()) : null
}
