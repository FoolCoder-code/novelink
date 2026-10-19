/** Ring slots shown at once. Calendars with more months slide a window over them. */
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

/** Month indices in ring order. The selection sits at `selectedSlot`; a list of 12 or fewer is shown whole. */
export function wheelWindow(count: number, selected: number, selectedSlot: number): number[] {
  if (count <= WINDOW) return Array.from({ length: count }, (_, i) => i)
  const start = wrap(selected - selectedSlot, count)
  return Array.from({ length: WINDOW }, (_, k) => wrap(start + k, count))
}

/** Slot after a step. Past the first or last slot the slot stays and the window slides. */
export function moveSlot(count: number, slot: number, delta: number): number {
  if (count <= WINDOW) return stepMonth(slot, delta, count)
  return Math.min(WINDOW - 1, Math.max(0, slot + delta))
}

/** Start and end of each sector as fractions of a full turn, sized by days. */
export function sectorSpans(days: number[]): { from: number; to: number }[] {
  const total = days.reduce((sum, d) => sum + d, 0)
  let acc = 0
  return days.map((d) => {
    const from = acc / total
    acc += d
    return { from, to: acc / total }
  })
}

/** Distance between two slots on the ring. The ring wraps, so the seam is no distance at all. */
export function slotDistance(count: number, a: number, b: number): number {
  const length = Math.min(count, WINDOW)
  const d = Math.abs(a - b)
  return Math.min(d, length - d)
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

/** Index of the sector that holds a fraction. Falls back to the last sector. */
export function slotAt(spans: { from: number; to: number }[], fraction: number): number {
  const hit = spans.findIndex((s) => fraction >= s.from && fraction < s.to)
  return hit === -1 ? spans.length - 1 : hit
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
