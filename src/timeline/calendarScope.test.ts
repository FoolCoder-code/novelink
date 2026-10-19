import { describe, expect, it } from 'vitest'
import type { EffectiveEvent } from '@/api/timeline'
import { gregorianEvents, isGregorianCalendar } from './calendarScope'

const item = (id: string, rulesetId: string | null) => ({ event: { id, rulesetId }, source: 'own' }) as EffectiveEvent

describe('isGregorianCalendar', () => {
  it('accepts the built-in Gregorian id and a missing id', () => {
    expect(isGregorianCalendar('gregorian')).toBe(true)
    expect(isGregorianCalendar(null)).toBe(true)
    expect(isGregorianCalendar(undefined)).toBe(true)
  })

  it('rejects any other calendar, including a 13-month one', () => {
    expect(isGregorianCalendar('rs-13')).toBe(false)
    expect(isGregorianCalendar('Gregorian')).toBe(false)
  })
})

describe('gregorianEvents', () => {
  it('keeps the Gregorian and unset-calendar events, in order, and drops the others', () => {
    const items = [item('a', 'gregorian'), item('b', 'rs-13'), item('c', null), item('d', 'rs-13')]
    expect(gregorianEvents(items).map((e) => e.event.id)).toEqual(['a', 'c'])
  })

  it('returns an empty list when no event is Gregorian', () => {
    expect(gregorianEvents([item('b', 'rs-13')])).toEqual([])
  })
})
