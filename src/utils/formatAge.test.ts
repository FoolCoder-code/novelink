import { describe, expect, it } from 'vitest'
import { formatAge } from './formatAge'

const label = (zh: string, en: string) => `${zh}|${en}`
const NOW = 10_000_000_000

describe('formatAge', () => {
  it('reads recent times as just now, including future timestamps', () => {
    expect(formatAge(NOW - 30_000, NOW, label)).toBe('剛剛|just now')
    expect(formatAge(NOW + 5_000, NOW, label)).toBe('剛剛|just now')
  })

  it('uses whole minutes, hours and days', () => {
    expect(formatAge(NOW - 12 * 60_000, NOW, label)).toBe('12 分鐘前|12 min ago')
    expect(formatAge(NOW - 2 * 3_600_000, NOW, label)).toBe('2 小時前|2 h ago')
    expect(formatAge(NOW - 3 * 86_400_000 - 1000, NOW, label)).toBe('3 天前|3 d ago')
  })
})
