import { describe, expect, it } from 'vitest'
import { formatDate } from './formatDate'

const day = new Date(2026, 0, 5, 9, 30).getTime()

describe('formatDate', () => {
  it('writes the local date in each offered format, with zero-padded month and day', () => {
    expect(formatDate(day, 'yyyy/MM/dd')).toBe('2026/01/05')
    expect(formatDate(day, 'yyyy-MM-dd')).toBe('2026-01-05')
    expect(formatDate(day, 'MM/dd/yyyy')).toBe('01/05/2026')
    expect(formatDate(day, 'dd/MM/yyyy')).toBe('05/01/2026')
  })
})
