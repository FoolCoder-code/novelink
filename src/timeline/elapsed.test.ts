import { describe, expect, it } from 'vitest'
import type { EventDate } from '@/api/timeline'
import type { Ruleset } from '@/db/calendar'
import { elapsed, elapsedText } from './elapsed'
import { GREGORIAN } from './rulesetMath'

const d = (year: number, month: number | null = null, day: number | null = null, hour: number | null = null): EventDate => ({ year, month, day, hour })

describe('elapsed', () => {
  it('counts years, months, days and hours', () => {
    expect(elapsed(d(312, 3, 5, 6), d(314, 5, 9, 10))).toEqual({ years: 2, months: 2, days: 4, hours: 4 })
  })

  it('keeps a month-end start within a shorter month, counting the end day', () => {
    // 31 January through 1 March stops on 2 March: one month on is 28 February, then two days.
    expect(elapsed(d(2023, 1, 31), d(2023, 3, 1))).toEqual({ years: 0, months: 1, days: 2, hours: 0 })
    expect(elapsed(d(2023, 1, 31), d(2023, 2, 28))).toEqual({ years: 0, months: 1, days: 1, hours: 0 })
  })

  it('counts in the calendar of the event', () => {
    const tide: Ruleset = { ...GREGORIAN, id: 'tide', leap: 'none', hoursPerDay: 20, months: Array.from({ length: 13 }, (_, i) => ({ ...GREGORIAN.months[0]!, name: `M${i + 1}`, days: 28 })) }
    expect(elapsed(d(1, 12, 20, 15), d(2, 1, 3, 5), tide)).toEqual({ years: 0, months: 1, days: 10, hours: 10 })
  })

  it('is null when the end is before the start', () => {
    expect(elapsed(d(5, 2), d(5, 1))).toBeNull()
  })
})

describe('elapsedText', () => {
  it('stops at the finer precision of the two dates and leaves out zero parts', () => {
    // March 312 through March 314 includes the last March.
    expect(elapsedText(d(312, 3), d(314, 3))).toEqual(['2 年 1 個月', '2 years 1 month'])
    expect(elapsedText(d(312, 3, 5), d(312, 4, 4))).toEqual(['1 個月', '1 month'])
    expect(elapsedText(d(312, 6, 1, 3), d(312, 6, 1, 4))).toEqual(['1 小時', '1 hour'])
  })

  it('counts a range that starts and ends on the same day as that day', () => {
    expect(elapsedText(d(312, 6, 1), d(312, 6, 1))).toEqual(['1 日', '1 day'])
    expect(elapsedText(d(312, 6, 1, 3), d(312, 6, 1, 3))).toEqual(['0 小時', '0 hours'])
  })
})
