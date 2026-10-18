import { describe, expect, it } from 'vitest'
import type { EventDate } from '@/api/timeline'
import {
  civilFromDays,
  clampDay,
  compareDates,
  dateAtIndex,
  daysFromCivil,
  daysInMonth,
  finestPrecision,
  formatDate,
  indexAt,
  isLeapYear,
  dateAtPosition,
  ordinal,
  precisionFits,
} from './date'

const d = (year: number, month: number | null = null, day: number | null = null, hour: number | null = null): EventDate => ({
  year,
  month,
  day,
  hour,
})

describe('ordinal', () => {
  it('places a year at its start and advances by month, day and hour', () => {
    expect(ordinal(d(417))).toBe(417)
    expect(ordinal(d(417, 7))).toBeCloseTo(417 + 181 / 365)
    expect(ordinal(d(417, 1, 1))).toBe(417)
    expect(ordinal(d(417, 1, 1, 12))).toBeCloseTo(417 + 0.5 / 365)
    expect(ordinal(d(416, 7))).toBeCloseTo(416 + 182 / 366)
  })

  it('inverts to the hour it lies in, so every precision reads it back', () => {
    expect(dateAtPosition(ordinal(d(416, 3, 1)))).toEqual(d(416, 3, 1, 0))
    expect(dateAtPosition(ordinal(d(417, 12, 31, 23)) + 1e-9)).toEqual(d(417, 12, 31, 23))
    expect(indexAt(dateAtPosition(ordinal(d(417, 3, 14)) + 0.5 / 365), 'month')).toBe(indexAt(d(417, 3), 'month'))
    expect(indexAt(dateAtPosition(ordinal(d(416, 3, 1))), 'day')).toBe(indexAt(d(416, 3, 1), 'day'))
  })

  it('keeps dates in the same year ordered', () => {
    expect(ordinal(d(417, 3, 14))).toBeLessThan(ordinal(d(417, 3, 15)))
    expect(ordinal(d(417, 12, 31))).toBeLessThan(ordinal(d(418)))
  })
})

describe('compareDates', () => {
  it('orders by year, then month, day and hour, treating missing fields as the first unit', () => {
    const dates = [d(418), d(417, 3, 14, 23), d(417, 3, 14), d(417, 3), d(416, 12, 31), d(417)]
    const sorted = [...dates].sort(compareDates)
    expect(sorted).toEqual([d(416, 12, 31), d(417), d(417, 3), d(417, 3, 14), d(417, 3, 14, 23), d(418)])
  })

  it('returns zero for equal dates', () => {
    expect(compareDates(d(417, 3), d(417, 3, null))).toBe(0)
  })
})

describe('precision', () => {
  it('reads the finest precision from the filled fields', () => {
    expect(finestPrecision(d(417))).toBe('year')
    expect(finestPrecision(d(417, 3))).toBe('month')
    expect(finestPrecision(d(417, 3, 14))).toBe('day')
    expect(finestPrecision(d(417, 3, 14, 23))).toBe('hour')
  })

  it('refuses a precision finer than the fields given', () => {
    expect(precisionFits('month', d(417))).toBe(false)
    expect(precisionFits('year', d(417, 3))).toBe(true)
    expect(precisionFits('hour', d(417, 3, 14, 23))).toBe(true)
  })
})

describe('formatDate', () => {
  it('shows only the filled fields without a precision', () => {
    expect(formatDate(d(417))).toBe('Y417')
    expect(formatDate(d(417, 3))).toBe('Y417-03')
    expect(formatDate(d(417, 3, 14, 23))).toBe('Y417-03-14 23:00')
    expect(formatDate(d(417, 3, 14, 23), null)).toBe('Y417-03-14 23:00')
  })

  it('truncates a complete date to the precision', () => {
    const full = d(417, 3, 14, 23)
    expect(formatDate(full, 'year')).toBe('Y417')
    expect(formatDate(full, 'month')).toBe('Y417-03')
    expect(formatDate(full, 'day')).toBe('Y417-03-14')
    expect(formatDate(full, 'hour')).toBe('Y417-03-14 23:00')
  })

  it('keeps the stored values when the precision is finer than the fields', () => {
    expect(formatDate(d(417, 3), 'day')).toBe('Y417-03')
  })
})

describe('daysInMonth', () => {
  it('follows the Gregorian leap rule for February', () => {
    expect(daysInMonth(0, 2)).toBe(29)
    expect(daysInMonth(-4, 2)).toBe(29)
    expect(daysInMonth(100, 2)).toBe(28)
    expect(daysInMonth(400, 2)).toBe(29)
    expect(daysInMonth(417, 2)).toBe(28)
    expect(daysInMonth(-100, 2)).toBe(28)
  })

  it('gives 30 days to April, June, September and November and 31 to the rest', () => {
    expect([1, 3, 5, 7, 8, 10, 12].map((m) => daysInMonth(417, m))).toEqual([31, 31, 31, 31, 31, 31, 31])
    expect([4, 6, 9, 11].map((m) => daysInMonth(417, m))).toEqual([30, 30, 30, 30])
  })
})

describe('clampDay', () => {
  it('lowers a day past the end of its month', () => {
    expect(clampDay(d(417, 2, 31, 9))).toEqual(d(417, 2, 28, 9))
    expect(clampDay(d(416, 2, 31))).toEqual(d(416, 2, 29))
    expect(clampDay(d(417, 4, 31))).toEqual(d(417, 4, 30))
  })

  it('leaves valid days and dates without a month or day unchanged', () => {
    expect(clampDay(d(417, 2, 28))).toEqual(d(417, 2, 28))
    expect(clampDay(d(417, 3, 31))).toEqual(d(417, 3, 31))
    expect(clampDay(d(417, 3))).toEqual(d(417, 3))
    expect(clampDay(d(417))).toEqual(d(417))
  })
})

describe('Gregorian leap years and day indexes', () => {
  it('follows the Gregorian rule for negative years too', () => {
    expect([-4, -100, -400, 1600, 1700, 2000].map(isLeapYear)).toEqual([true, false, true, true, false, true])
    expect(daysInMonth(-4, 2)).toBe(29)
    expect(daysInMonth(-100, 2)).toBe(28)
  })

  it('round-trips days through civil dates across the year range', () => {
    for (const days of [-800_000, -719_468, -1, 0, 10_957, 2_900_000]) {
      const { year, month, day } = civilFromDays(days)
      expect(daysFromCivil(year, month, day)).toBe(days)
    }
    expect(civilFromDays(daysFromCivil(-5, 3, 1))).toEqual({ year: -5, month: 3, day: 1 })
    expect(daysFromCivil(1970, 1, 1)).toBe(0)
  })

  it('places Feb 28 and Mar 1 one day apart only in a common year', () => {
    expect(daysFromCivil(417, 3, 1) - daysFromCivil(417, 2, 28)).toBe(1)
    expect(daysFromCivil(416, 3, 1) - daysFromCivil(416, 2, 28)).toBe(2)
  })

  it('reads an index back as the complete date at its precision', () => {
    expect(dateAtIndex(indexAt(d(417, 3, 17, 9), 'hour'), 'hour')).toEqual(d(417, 3, 17, 9))
    expect(dateAtIndex(indexAt(d(-99_999, 12, 31), 'day'), 'day')).toEqual(d(-99_999, 12, 31, 0))
    expect(dateAtIndex(indexAt(d(417, 5), 'month'), 'month')).toEqual(d(417, 5, 1, 0))
    expect(dateAtIndex(indexAt(d(417, 5, 9), 'year'), 'year')).toEqual(d(417, 1, 1, 0))
  })
})
