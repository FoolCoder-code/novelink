/** Most slices the disc is cut into. A calendar with more months shows this many around the selection. */
export const MAX_SLICES = 12
/** Outward growth of the selected slice, px. */
export const FISH_MAX = 10
/** Label opacity lost per slice away from the selection. */
export const FADE_STEP = 0.2
/** Label opacity floor. */
export const FADE_MIN = 0.25
/** Largest year magnitude the picker accepts. */
export const YEAR_LIMIT = 99999

/** Index inside a cycle of `n`, for any integer. */
export const wrapIndex = (x: number, n: number) => ((x % n) + n) % n

export interface MonthSpec {
  name: string
  days: number
}

/** Equal slices the disc is cut into: one per month, up to MAX_SLICES. */
export function sliceCount(months: number): number {
  return Math.min(months, MAX_SLICES)
}

/** Signed offset of a residue on a cycle of `slices`, on the shorter way round: 5 back to 6 forward on 12. */
const signedOffset = (r: number, slices: number) => (r > Math.floor(slices / 2) ? r - slices : r)

/** Signed slices from the selection to a slice. */
export function sliceOffset(months: number, turns: number, slice: number): number {
  const slices = sliceCount(months)
  return signedOffset(wrapIndex(slice - turns, slices), slices)
}

/** Signed steps from one month to another on the shorter way round a calendar. */
export function stepsBetween(from: number, to: number, months: number): number {
  return signedOffset(wrapIndex(to - from, months), months)
}

/** Signed slice offset under a pointer angle (radians, SVG frame, 9 o'clock is π). */
export function pointerOffset(months: number, angle: number): number {
  const slices = sliceCount(months)
  return signedOffset(wrapIndex(Math.round((Math.PI - angle) / ((2 * Math.PI) / slices)), slices), slices)
}

/** Fisheye growth: only the selected slice grows. */
export function fisheyeGrowth(dist: number): number {
  return dist === 0 ? FISH_MAX : 0
}

export function labelOpacity(dist: number): number {
  return Math.max(FADE_MIN, 1 - FADE_STEP * dist)
}

export function clampDay(day: number, daysInMonth: number): number {
  return Math.min(daysInMonth, Math.max(1, day))
}

export function stepMonth(index: number, delta: number, count: number): number {
  return wrapIndex(index + delta, count)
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
