import { describe, expect, it } from 'vitest'
import type { EventDate } from '@/api/timeline'
import { compareDates, finestPrecision, formatDate, ordinal, precisionFits } from './date'

const d = (year: number, month: number | null = null, day: number | null = null, hour: number | null = null): EventDate => ({
  year,
  month,
  day,
  hour,
})

describe('ordinal', () => {
  it('places a year at its start and advances by month, day and hour', () => {
    expect(ordinal(d(417))).toBe(417)
    expect(ordinal(d(417, 7))).toBeCloseTo(417 + 6 / 12)
    expect(ordinal(d(417, 1, 1))).toBe(417)
    expect(ordinal(d(417, 1, 1, 12))).toBeCloseTo(417 + 0.5 / 372)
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
  it('shows only the filled fields', () => {
    expect(formatDate(d(417))).toBe('Y417')
    expect(formatDate(d(417, 3))).toBe('Y417-03')
    expect(formatDate(d(417, 3, 14, 23))).toBe('Y417-03-14 23:00')
  })
})
