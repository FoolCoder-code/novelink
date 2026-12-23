import type { EventDate, Precision } from '@/api/timeline'
import type { Ruleset } from '@/db/calendar'
import { compareDates, finestPrecision } from './date'
import { GREGORIAN, daysIn, indexAt } from './rulesetMath'

export interface Elapsed {
  years: number
  months: number
  days: number
  hours: number
}

const ORDER: Precision[] = ['year', 'month', 'day', 'hour']

/**
 * The time from `start` to `end` on `ruleset`, in whole years, months, days and hours. The end is an instant, as
 * on the axis. Whole months are counted from the start, its day kept within shorter months; the rest is days and
 * hours. Null when the end is before the start.
 */
export function elapsed(start: EventDate, end: EventDate, ruleset: Ruleset = GREGORIAN): Elapsed | null {
  const a = { year: start.year, month: start.month ?? 1, day: start.day ?? 1, hour: start.hour ?? 0 }
  const b = { year: end.year, month: end.month ?? 1, day: end.day ?? 1, hour: end.hour ?? 0 }
  if (compareDates(b, a) < 0) return null
  const perYear = ruleset.months.length
  const after = (months: number) => {
    const slot = a.month - 1 + months
    const year = a.year + Math.floor(slot / perYear)
    const month = (slot % perYear) + 1
    return { year, month, day: Math.min(a.day, daysIn(ruleset, month - 1, year)), hour: a.hour }
  }
  let months = (b.year - a.year) * perYear + (b.month - a.month)
  while (months > 0 && compareDates(after(months), b) > 0) months -= 1
  const hours = indexAt(ruleset, b) - indexAt(ruleset, after(months))
  return {
    years: Math.floor(months / perYear),
    months: months % perYear,
    days: Math.floor(hours / ruleset.hoursPerDay),
    hours: hours % ruleset.hoursPerDay,
  }
}

/** The elapsed time as `[zh, en]`, down to the finer precision of the two dates, zero parts left out. */
export function elapsedText(start: EventDate, end: EventDate, ruleset: Ruleset = GREGORIAN): [string, string] | null {
  const span = elapsed(start, end, ruleset)
  if (!span) return null
  const finest = Math.max(ORDER.indexOf(finestPrecision(start)), ORDER.indexOf(finestPrecision(end)))
  const parts: [number, string, string, string][] = [
    [span.years, '年', 'year', 'years'],
    [span.months, '個月', 'month', 'months'],
    [span.days, '日', 'day', 'days'],
    [span.hours, '小時', 'hour', 'hours'],
  ]
  const shown = parts.slice(0, finest + 1).filter(([n]) => n > 0)
  if (shown.length === 0) {
    const [, zh, one, many] = parts[finest]!
    return [`0 ${zh}`, `0 ${many || one}`]
  }
  return [shown.map(([n, zh]) => `${n} ${zh}`).join(' '), shown.map(([n, , one, many]) => `${n} ${n === 1 ? one : many}`).join(' ')]
}
