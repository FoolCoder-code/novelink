import { describe, expect, it } from 'vitest'
import { formatClock } from './formatClock'

describe('formatClock', () => {
  it('formats local time as zero-padded 24-hour HH:MM', () => {
    expect(formatClock(new Date(2026, 9, 17, 9, 5).getTime())).toBe('09:05')
    expect(formatClock(new Date(2026, 9, 17, 14, 32).getTime())).toBe('14:32')
  })
})
