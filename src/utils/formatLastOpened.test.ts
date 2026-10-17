import { beforeEach, describe, expect, it } from 'vitest'
import { formatLastOpened } from './formatLastOpened'

const now = new Date(2026, 9, 16, 15, 40).getTime()
const at = (y: number, m: number, d: number, h = 9, min = 12) => new Date(y, m, d, h, min).getTime()

// The Chinese assertions run with secondary off; the English test below sets its own language.
beforeEach(() => {
  localStorage.setItem('novelink.primaryLanguage', 'zh-Hant')
  localStorage.setItem('novelink.secondaryLanguage', 'off')
})

describe('formatLastOpened', () => {
  it('follows the saved primary language', () => {
    localStorage.setItem('novelink.primaryLanguage', 'en')
    expect(formatLastOpened(at(2026, 9, 13), now)).toBe('3 days ago')
    expect(formatLastOpened(at(2026, 9, 9), now)).toBe('Last week')
  })

  it('shows the time for the same day', () => {
    expect(formatLastOpened(at(2026, 9, 16, 9, 12), now)).toBe('今天 09:12')
  })

  it('counts 1 to 6 days ago', () => {
    expect(formatLastOpened(at(2026, 9, 13), now)).toBe('3 天前')
    expect(formatLastOpened(at(2026, 9, 15), now)).toBe('1 天前')
  })

  it('uses 上週 for 7 to 13 days ago', () => {
    expect(formatLastOpened(at(2026, 9, 9), now)).toBe('上週')
    expect(formatLastOpened(at(2026, 9, 3), now)).toBe('上週')
  })

  it('uses month and day for older dates', () => {
    expect(formatLastOpened(at(2026, 9, 2), now)).toBe('10 月 2 日')
    expect(formatLastOpened(at(2026, 0, 31), now)).toBe('1 月 31 日')
  })

  it('treats future timestamps as today', () => {
    expect(formatLastOpened(at(2026, 9, 20, 8, 5), now)).toBe('今天 15:40')
  })
})
