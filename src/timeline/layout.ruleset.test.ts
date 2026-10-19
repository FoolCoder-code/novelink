import { describe, expect, it } from 'vitest'
import type { EffectiveEvent, Event, EventDate, Lane } from '@/api/timeline'
import type { Ruleset } from '@/db/calendar'
import { buildLayout, DEFAULT_ROW_PITCH } from './layout'
import { SCALES } from './scale'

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

const at = (year: number, month: number, day: number, hour: number | null = null): EventDate => ({ year, month, day, hour })

function ev(id: string, start: EventDate, end: EventDate | null = null): EffectiveEvent {
  const event: Event = {
    rulesetId: 'thirteen',
    id,
    title: id,
    laneId: 'l1',
    start,
    end,
    precision: 'day',
    locationEntryId: null,
    sceneId: null,
    description: null,
    image: null,
    participants: [],
    createdAt: 0,
    updatedAt: 0,
  }
  return { event, source: 'own', overriddenFields: [] }
}

const layoutOn = (events: EffectiveEvent[], scale: Parameters<typeof buildLayout>[2], window?: { start: number | null; years: number }) =>
  buildLayout(events, LANES, scale, 1, window, DEFAULT_ROW_PITCH, CAL)

describe('buildLayout on a 13-month, 20-hour calendar', () => {
  const point = ev('p', at(0, 13, 1))

  it('ticks at year scale mark each year', () => {
    const { ticks } = layoutOn([point], 'year')
    expect(ticks.map((t) => t.label)).toEqual(['Y-1', 'Y0', 'Y1', 'Y2'])
    expect(ticks.map((t) => t.position)).toEqual([-1, 0, 1, 2])
  })

  it('ticks at month scale mark each of the thirteen months', () => {
    const { ticks } = layoutOn([point], 'month')
    expect(ticks).toHaveLength(40)
    expect(ticks[13]).toEqual({ position: 0, label: 'Y0-01' })
    expect(ticks[25].label).toBe('Y0-13')
    expect(ticks[25].position).toBeCloseTo(360 / 388, 12)
  })

  it('ticks at quarter scale fall back to month', () => {
    expect(layoutOn([point], 'quarter').ticks).toEqual(layoutOn([point], 'month').ticks)
  })

  it('ticks at day scale mark each of the 388 days a year', () => {
    const { ticks } = layoutOn([point], 'day')
    expect(ticks).toHaveLength(3 * 388 + 1)
    expect(ticks.at(-1)).toEqual({ position: 2, label: 'Y2-01-01' })
  })

  it('ticks at hour scale mark each of the 20 hours a day', () => {
    const { ticks } = layoutOn([point], 'hour', { start: 0, years: 0.05 })
    expect(ticks.find((t) => t.position === 0)?.label).toBe('Y0-01-01 00:00')
    expect(ticks[1].position - ticks[0].position).toBeCloseTo(1 / 7760, 12)
  })

  it('places a point in month 13 at its calendar position', () => {
    const [lane] = layoutOn([point], 'year').lanes
    expect(lane.items[0].x).toBeCloseTo((360 / 388 + 1) * 120, 6)
  })

  it('places a range from month 1 to the last day of month 13 by its calendar width', () => {
    const range = ev('r', at(0, 1, 1), at(0, 13, 28))
    const [item] = layoutOn([range], 'year').lanes[0].items
    expect(item.x).toBeCloseTo(120, 6)
    expect(item.width).toBeCloseTo((387 / 388) * 120, 6)
  })

  it.each(SCALES)('never throws for events dated in month 13 at %s scale', (scale) => {
    const events = [point, ev('q', at(0, 12, 30), at(0, 13, 28, 19)), ev('h', at(0, 13, 28, 5))]
    expect(() => layoutOn(events, scale)).not.toThrow()
    expect(() => layoutOn(events, scale, { start: -0.5, years: 1 })).not.toThrow()
  })
})
