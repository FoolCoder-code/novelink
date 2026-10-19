import { describe, expect, it } from 'vitest'
import type { EventDate } from '@/api/timeline'
import { dateAtPosition, ordinal, yearLength } from './date'
import { clampStart, pxPerYear, stepStart, TICK_PX, unitOfDate, type AxisSpan } from './scale'

/** Hours from 1970-01-01 00:00 UTC, read from the platform calendar as an independent oracle. */
function hoursOf(year: number, month: number, day: number, hour: number): number {
  const t = new Date(0)
  t.setUTCFullYear(year, month - 1, day)
  t.setUTCHours(hour, 0, 0, 0)
  return t.getTime() / 3600000
}

const YEARS = [-400, -101, -100, -4, -1, 0, 1, 4, 1600, 1700, 1900, 2000, 2024, 2100, 2400]
const DATES: EventDate[] = YEARS.flatMap((year) => [
  { year, month: 1, day: 1, hour: 0 },
  { year, month: 2, day: 28, hour: 5 },
  { year, month: 7, day: 15, hour: 12 },
  { year, month: 12, day: 31, hour: 23 },
])
const POSITIONS = YEARS.flatMap((year) => [year, year + 0.1234, year + 0.5, year + 0.99999])

describe('Gregorian results match the platform calendar', () => {
  it.each(DATES.map((date) => [date] as const))('ordinal of %j', (date) => {
    const start = hoursOf(date.year, 1, 1, 0)
    const expected =
      date.year + (hoursOf(date.year, date.month!, date.day!, date.hour!) - start) / (hoursOf(date.year + 1, 1, 1, 0) - start)
    expect(ordinal(date)).toBe(expected)
    expect(ordinal(date, undefined)).toBe(expected)
  })

  it.each(POSITIONS.map((p) => [p] as const))('dateAtPosition of %s', (position) => {
    const year = Math.floor(position + 1e-9)
    const start = hoursOf(year, 1, 1, 0)
    const hours = Math.floor((position - year) * 24 * ((hoursOf(year + 1, 1, 1, 0) - start) / 24) + 1e-6)
    const t = new Date((start + hours) * 3600000)
    expect(dateAtPosition(position)).toEqual({
      year: t.getUTCFullYear(),
      month: t.getUTCMonth() + 1,
      day: t.getUTCDate(),
      hour: t.getUTCHours(),
    })
  })

  it.each(YEARS.map((year) => [year] as const))('yearLength of %i in days', (year) => {
    const days = (hoursOf(year + 1, 1, 1, 0) - hoursOf(year, 1, 1, 0)) / 24
    expect(yearLength(year)).toBe(days)
  })

  it.each(DATES.map((date) => [date] as const))('unit counts of %j', (date) => {
    const { year, month, day, hour } = date as { year: number; month: number; day: number; hour: number }
    expect(unitOfDate(date, 'year')).toBe(year)
    expect(unitOfDate(date, 'month')).toBe(year * 12 + month - 1)
    expect(unitOfDate(date, 'quarter')).toBe(Math.floor((year * 12 + month - 1) / 3))
    expect(unitOfDate(date, 'day')).toBe(hoursOf(year, month, day, 0) / 24)
    expect(unitOfDate(date, 'hour')).toBe(hoursOf(year, month, day, hour))
  })

  it('keeps the zoom and the window step at their Gregorian values', () => {
    expect(pxPerYear('day')).toBe(TICK_PX * (146097 / 400))
    expect(pxPerYear('hour')).toBe(TICK_PX * (146097 / 400) * 24)
    const span: AxisSpan = { from: 410, to: 420, viewYears: 3 }
    expect(stepStart(412, 3, 'day', span)).toBe(clampStart(412 + 3 / (146097 / 400), span))
    expect(stepStart(412, -2, 'quarter', span)).toBe(clampStart(412 - 2 / 4, span))
  })
})
