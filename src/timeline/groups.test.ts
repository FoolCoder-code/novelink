import { describe, expect, it } from 'vitest'
import type { EffectiveEvent, EventDate, Lane } from '@/api/timeline'
import { buildLayout, DEFAULT_STYLE, eventLevel, type LayoutStyle } from './layout'
import { GREGORIAN } from './rulesetMath'

const d = (year: number, month: number | null = null, day: number | null = null, hour: number | null = null): EventDate => ({ year, month, day, hour })
const lanes: Lane[] = [{ rulesetId: 'gregorian', id: 'l1', name: 'L', sort: 0, shape: 'circle', color: null, origin: 'own' }]
function ev(id: string, start: EventDate, end: EventDate | null, precision: EffectiveEvent['event']['precision'] = 'day'): EffectiveEvent {
  return {
    event: { id, title: id, laneId: 'l1', rulesetId: 'gregorian', start, end, precision, locationEntryId: null, sceneId: null, description: null, image: null, participants: [], createdAt: 0, updatedAt: 0 },
    source: 'own',
    overriddenFields: [],
  }
}
const days = (from: number, count: number, gap = 3) => Array.from({ length: count }, (_, i) => ev(`d${from + i * gap}`, d(312, 2, from + i * gap), d(312, 2, from + i * gap)))
const style = (grouping: LayoutStyle['grouping']): LayoutStyle => ({ ...DEFAULT_STYLE, grouping })
const lane = (events: EffectiveEvent[], scale: 'year' | 'month' | 'day', grouping: LayoutStyle['grouping'] = 'beam') =>
  buildLayout(events, lanes, scale, 1, undefined, undefined, GREGORIAN, null, style(grouping)).lanes[0]!

describe('event groups', () => {
  it('reads the level of an event from its length, not from how its dates are stored', () => {
    expect(eventLevel(ev('a', d(312, 1, 20), d(312, 3, 18)), GREGORIAN)).toBe('month')
    expect(eventLevel(ev('b', d(312, 2, 3), d(312, 2, 4)), GREGORIAN)).toBe('day')
    expect(eventLevel(ev('c', d(312, 2, 3, 19), d(312, 2, 3, 20), 'hour'), GREGORIAN)).toBe('hour')
    expect(eventLevel(ev('p', d(312, 2, 3), null), GREGORIAN)).toBe('day')
  })

  it('merges a run of short events finer than the view at the top of the lane, and keeps a longer one out', () => {
    const long = ev('long', d(312, 1, 20), d(312, 3, 18))
    const l = lane([long, ...days(3, 6)], 'year')
    expect(l.groups).toHaveLength(1)
    expect(l.groups[0]).toMatchObject({ level: 'day', row: 0, text: '6 個事件' })
    expect(l.groups[0]!.members.map((m) => m.event.id)).toEqual(['d3', 'd6', 'd9', 'd12', 'd15', 'd18'])
    // Every event stays in the items; merged ones name their group, the long one is drawn below the group's row.
    expect(l.items).toHaveLength(7)
    expect(l.items.find((i) => i.event.event.id === 'long')).toMatchObject({ group: null, row: 1 })
    expect(l.items.filter((i) => i.group === 'd3')).toHaveLength(6)
  })

  it('shows each event once the view reaches their own scale', () => {
    expect(lane(days(3, 6), 'day').groups).toHaveLength(0)
  })

  it('needs at least three close events, and breaks a run at a wide gap', () => {
    expect(lane(days(3, 2), 'year').groups).toHaveLength(0)
    // At month scale a quarter month is about 7.6 days: a 10-day gap breaks the run.
    const split = lane([...days(1, 3), ...days(20, 3)], 'month')
    expect(split.groups.map((g) => g.members.length)).toEqual([3, 3])
  })

  it('does not merge when merging is off', () => {
    expect(lane(days(3, 6), 'year', 'off').groups).toHaveLength(0)
  })
})

describe('group rows', () => {
  it('lets an event far from any group use the top row', () => {
    const far = ev('far', d(315, 6, 1), d(315, 6, 1))
    const l = lane([...days(3, 6), far], 'year')
    expect(l.groups[0]!.row).toBe(0)
    expect(l.items.find((i) => i.event.event.id === 'far')!.row).toBe(0)
  })
})
