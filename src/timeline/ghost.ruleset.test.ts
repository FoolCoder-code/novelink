import { describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { EffectiveEvent, Lane } from '@/api/timeline'
import type { Ruleset } from '@/db/calendar'
import { emptyDraft, type DateDraft, type EventDraft } from './draft'
import { ghostSpan } from './ghost'
import { DEFAULT_ROW_PITCH, rowInset } from './layout'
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
  it('centres a point on month 13 at its calendar position, year scale', () => {
    const ghost = ghostSpan(draftWith({ start: at(0, 13, 28) }), LANES, 'year', 1, -1, 3, [], CAL)
    expect(ghost).toMatchObject({ kind: 'point', laneId: 'l1', outside: null, width: 28 })
    expect(ghost!.left + 14).toBeCloseTo((387 / 388 + 1) * TICK_PX, 6)
  })

  it('draws a range from month 1 through the last day of month 13 as the whole calendar year', () => {
    const ghost = ghostSpan(draftWith({ start: at(0, 1, 1), end: at(0, 13, 28) }), LANES, 'year', 1, -1, 3, [], CAL)
    expect(ghost).toMatchObject({ kind: 'range', left: TICK_PX })
    expect(ghost!.width).toBeCloseTo(TICK_PX, 6)
  })

  it('accepts a month-13 draft, since it validates against the calendar it is laid out on', () => {
    expect(ghostSpan(draftWith({ start: at(0, 13, 1) }), LANES, 'month', 1, -1, 3, [], CAL)).not.toBeNull()
  })
})

describe('ghostSpan packs against overlaps on a 13-month calendar', () => {
  const ev = (id: string, start: DateDraft, end: DateDraft | null): EffectiveEvent => ({
    event: {
      id,
      title: id,
      laneId: 'l1',
      rulesetId: 'thirteen',
      start: { year: start.year!, month: start.month, day: start.day, hour: start.hour },
      end: end && { year: end.year!, month: end.month, day: end.day, hour: end.hour },
      precision: 'day',
      locationEntryId: null,
      sceneId: null,
      description: null,
      image: null,
      participants: [],
      createdAt: 0,
      updatedAt: 0,
    },
    source: 'own',
    overriddenFields: [],
  })

  it('moves a ranged ghost that contains a month-13 point onto a new row', () => {
    const others = [ev('p', at(0, 13, 10), null)]
    const ghost = ghostSpan(draftWith({ start: at(0, 12, 1), end: at(0, 13, 28) }), LANES, 'year', 1, -1, 3, others, CAL)
    expect(ghost!.rowTop).toBeGreaterThan(rowInset(DEFAULT_ROW_PITCH))
  })

  it('moves a point ghost inside a ranged event that crosses the year boundary onto a new row', () => {
    const others = [ev('r', at(0, 12, 20), at(1, 2, 5))]
    const ghost = ghostSpan(draftWith({ start: at(1, 1, 1) }), LANES, 'year', 1, -1, 3, others, CAL)
    expect(ghost!.rowTop).toBeGreaterThan(rowInset(DEFAULT_ROW_PITCH))
  })

  it('keeps a ghost on row 0 when a range starts the day after a month-13 range ends', () => {
    // The other range includes 13/1, so a range from 13/2 only touches it.
    const others = [ev('r', at(0, 1, 1), at(0, 13, 1))]
    const ghost = ghostSpan(draftWith({ start: at(0, 13, 2), end: at(0, 13, 3) }), LANES, 'month', 1, -1, 3, others, CAL)
    expect(ghost!.rowTop).toBe(rowInset(DEFAULT_ROW_PITCH))
  })
})
