import { describe, expect, it } from 'vitest'
import type { EffectiveEvent, EventDate, Lane } from '@/api/timeline'
import type { Ruleset } from '@/db/calendar'
import { laneNeighbors } from './neighbors'

/** Thirteen months: twelve of 30 days and a 28-day thirteenth. 20 hours a day, no leap day. */
const CAL: Ruleset = {
  id: 'thirteen',
  name: 'Thirteen',
  hoursPerDay: 20,
  minutesPerHour: 60,
  months: [...Array.from({ length: 12 }, (_, i) => ({ name: `M${i + 1}`, days: 30 })), { name: 'M13', days: 28 }],
  leap: 'none',
  offsetHours: 0,
}

const at = (month: number, day: number): EventDate => ({ year: 0, month, day, hour: null })

function ev(id: string, start: EventDate): EffectiveEvent {
  const event = {
    rulesetId: 'thirteen',
    id,
    title: id,
    laneId: 'l1',
    start,
    end: null,
    precision: 'day',
    locationEntryId: null,
    sceneId: null,
    description: null,
    image: null,
    participants: [],
    createdAt: 0,
    updatedAt: 0,
  } as EffectiveEvent['event']
  return { event, source: 'own', overriddenFields: [] }
}

describe('laneNeighbors on a 13-month calendar', () => {
  const events = [ev('c', at(13, 28)), ev('a', at(12, 30)), ev('b', at(13, 1))]

  it('orders month 13 after month 12 and finds both neighbours', () => {
    const { previous, next } = laneNeighbors(events, 'b', [{ id: 'l1' } as Lane], () => false, CAL)
    expect(previous?.event.id).toBe('a')
    expect(next?.event.id).toBe('c')
  })
})
