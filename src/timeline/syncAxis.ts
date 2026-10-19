import type { Ruleset } from '@/db/calendar'
import { yearLength } from './date'
import { absoluteHours, partsAtAbsolute, yearHours } from './rulesetMath'

/** A calendar's axis: its ruleset and where its year 0 sits on the shared hour axis. */
export interface AxisCalendar {
  ruleset: Ruleset
  offsetHours: number
}

/** Shared-axis hours at a fractional position on `axis`, so the fraction inside an hour survives. */
function hoursAt(position: number, { ruleset, offsetHours }: AxisCalendar): number {
  const year = Math.floor(position)
  const start = absoluteHours(ruleset, offsetHours, { year, month: 1, day: 1, hour: 0 })
  return start + (position - year) * ruleset.hoursPerDay * yearLength(year, ruleset)
}

/** The inverse of `hoursAt`. */
function positionAt(hours: number, { ruleset, offsetHours }: AxisCalendar): number {
  const { year } = partsAtAbsolute(ruleset, offsetHours, Math.floor(hours))
  const start = absoluteHours(ruleset, offsetHours, { year, month: 1, day: 1, hour: 0 })
  return year + (hours - start) / (ruleset.hoursPerDay * yearLength(year, ruleset))
}

/** Moves a position on the `from` axis to the same instant on the `to` axis. */
export function syncPosition({
  position,
  from,
  to,
}: {
  position: number
  from: AxisCalendar
  to: AxisCalendar
}): number {
  return positionAt(hoursAt(position, from), to)
}

/** Pixels per year of a block under a shared pixels-per-hour zoom, using its calendar's common-year hours. */
export function pxPerYear(pxPerHour: number, ruleset: Ruleset): number {
  return pxPerHour * yearHours(ruleset)
}
