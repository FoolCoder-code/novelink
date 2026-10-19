import { describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { Lane } from '@/api/timeline'
import type { Ruleset } from '@/db/calendar'
import { emptyDraft, type DateDraft, type EventDraft } from './draft'
import { ghostSpan } from './ghost'
import { TICK_PX } from './scale'

setActivePinia(createPinia())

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

const LANES: Lane[] = [{ rulesetId: 'thirteen', id: 'l1', name: '主線', sort: 0, shape: 'circle', color: null, origin: 'own' }]

const at = (year: number, month: number | null, day: number | null, hour: number | null = null): DateDraft => ({ year, month, day, hour })

function draftWith(patch: Partial<EventDraft>): EventDraft {
  return { ...emptyDraft('l1', 'thirteen'), title: '倉庫之夜', ...patch }
}

describe('ghostSpan on a 13-month calendar', () => {
  it('draws a point on month 13 at its calendar position, year scale', () => {
    const ghost = ghostSpan(draftWith({ start: at(0, 13, 28) }), LANES, 'year', 1, -1, 3, [], CAL)
    expect(ghost).toMatchObject({ kind: 'point', laneId: 'l1', outside: null, width: 28 })
    expect(ghost!.left).toBeCloseTo((387 / 388 + 1) * TICK_PX, 6)
  })

  it('draws a range from month 1 to the last day of month 13 by its calendar width', () => {
    const ghost = ghostSpan(draftWith({ start: at(0, 1, 1), end: at(0, 13, 28) }), LANES, 'year', 1, -1, 3, [], CAL)
    expect(ghost).toMatchObject({ kind: 'range', left: TICK_PX })
    expect(ghost!.width).toBeCloseTo((387 / 388) * TICK_PX, 6)
  })

  it('accepts a month-13 draft, since it validates against the calendar it is laid out on', () => {
    expect(ghostSpan(draftWith({ start: at(0, 13, 1) }), LANES, 'month', 1, -1, 3, [], CAL)).not.toBeNull()
  })
})
