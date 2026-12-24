import { describe, expect, it } from 'vitest'
import type { EventDate } from '@/api/timeline'
import type { Ruleset } from '@/db/calendar'
import { endEdge, endPrecision, lastIncluded, ordinal } from './date'
import { GREGORIAN } from './rulesetMath'

const d = (year: number, month: number | null = null, day: number | null = null, hour: number | null = null): EventDate => ({ year, month, day, hour })
const days = (start: EventDate, end: EventDate, precision: 'day' | 'month' | 'year' | 'hour' | null) => (ordinal(endEdge(end, precision)) - ordinal(start)) * 365

describe('end edge', () => {
  it('counts a day end as the whole day, with or without filled finer fields', () => {
    expect(days(d(2023, 10, 2), d(2023, 10, 2), 'day')).toBeCloseTo(1, 6)
    expect(days(d(2023, 10, 2, 0), d(2023, 10, 2, 0), 'day')).toBeCloseTo(1, 6)
    expect(days(d(2023, 10, 2), d(2023, 10, 4), null)).toBeCloseTo(3, 6)
  })

  it('counts month and year ends as their whole unit', () => {
    expect(endEdge(d(2023, 2, 1, 0), 'month')).toEqual(d(2023, 3, 1, 0))
    expect(endEdge(d(3), 'year')).toEqual(d(4, 1, 1, 0))
    expect(endEdge(d(2024, 2), null)).toEqual(d(2024, 3, 1, 0))
  })

  it('keeps an hour end as an instant', () => {
    expect(endEdge(d(2023, 10, 2, 15), 'hour')).toEqual(d(2023, 10, 2, 15))
  })

  it('never counts finer than the end has fields', () => {
    expect(endPrecision(d(2023, 10), 'day')).toBe('month')
    expect(endPrecision(d(2023, 10, 2, 0), 'day')).toBe('day')
  })

  it('crosses a February and the 13th month of a custom calendar', () => {
    expect(endEdge(d(2024, 2, 29), 'day')).toEqual(d(2024, 3, 1, 0))
    const tide: Ruleset = { ...GREGORIAN, id: 'tide', leap: 'none', hoursPerDay: 20, months: Array.from({ length: 13 }, (_, i) => ({ ...GREGORIAN.months[0]!, name: `M${i + 1}`, days: 28 })) }
    expect(endEdge(d(5, 13, 28), 'day', tide)).toEqual(d(6, 1, 1, 0))
    expect(endEdge(d(5, 13), 'month', tide)).toEqual(d(6, 1, 1, 0))
  })

  it('turns an edge back into the last whole unit before it', () => {
    expect(lastIncluded(d(2023, 10, 5, 0), 'day')).toEqual(d(2023, 10, 4, 0))
    expect(lastIncluded(d(2024, 3, 1, 0), 'month')).toEqual(d(2024, 2, 1, 0))
    expect(lastIncluded(d(2023, 10, 2, 15), 'hour')).toEqual(d(2023, 10, 2, 15))
    expect(lastIncluded(endEdge(d(2023, 10, 4), 'day'), 'day')).toEqual(d(2023, 10, 4, 0))
  })
})
