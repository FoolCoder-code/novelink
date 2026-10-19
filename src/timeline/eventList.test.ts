import { describe, expect, it } from 'vitest'
import type { EffectiveEvent, Event, EventDate, EventSource, Lane } from '@/api/timeline'
import {
  arrangeEvents,
  calendarsOf,
  DEFAULT_QUERY,
  filterEvents,
  groupEvents,
  laneKeyOf,
  NO_LANE,
  sortEventList,
  type ListQuery,
} from './eventList'

const d = (year: number, month: number | null = null): EventDate => ({ year, month, day: null, hour: null })

function ev(id: string, title: string, start: EventDate | null, laneId: string | null, source: EventSource = 'own', createdAt = 0): EffectiveEvent {
  const event: Event = { rulesetId: null,
    id,
    title,
    laneId,
    start,
    end: null,
    precision: start ? 'year' : null,
    locationEntryId: null,
    sceneId: null,
    description: null,
    image: null,
    participants: [],
    createdAt,
    updatedAt: 0,
  }
  return { event, source, overriddenFields: [] }
}

const lanes: Lane[] = [
  { rulesetId: 'gregorian', id: 'l1', name: '主線', sort: 0, shape: 'circle', color: null, origin: 'own' },
  { rulesetId: 'gregorian', id: 'l2', name: '林默', sort: 1, shape: 'circle', color: null, origin: 'group' },
  { rulesetId: 'gregorian', id: 'l3', name: '空軌道', sort: 2, shape: 'circle', color: null, origin: 'own' },
]

const items = [
  ev('a', 'Beta', d(5), 'l1', 'own', 1),
  ev('b', 'alpha', d(2), 'l2', 'group', 2),
  ev('c', 'Gamma', null, null, 'own', 3),
  ev('d', 'Delta', d(2), 'l1', 'overridden', 4),
  ev('e', 'Epsilon', d(9), 'ghost', 'group', 5),
  ev('f', 'Zeta', d(1), 'l3', 'own', 6),
]

const ids = (list: EffectiveEvent[]) => list.map((e) => e.event.id)
const query = (patch: Partial<ListQuery> = {}): ListQuery => ({ ...DEFAULT_QUERY, ...patch })

describe('laneKeyOf', () => {
  it('keys a known lane by its id', () => {
    expect(laneKeyOf('l2', lanes)).toBe('l2')
  })

  it('keys a missing, null or unknown lane as the none lane', () => {
    expect(laneKeyOf(null, lanes)).toBe(NO_LANE)
    expect(laneKeyOf('ghost', lanes)).toBe(NO_LANE)
  })
})

describe('filterEvents', () => {
  it('keeps everything under the default query', () => {
    expect(filterEvents(items, DEFAULT_QUERY, lanes, true)).toHaveLength(items.length)
  })

  it.each([
    ['a lane', { lane: 'l1' }, ['a', 'd']],
    ['the none lane', { lane: NO_LANE }, ['c', 'e']],
    ['overridden source', { source: 'overridden' as const }, ['d']],
    ['inherited source', { source: 'inherited' as const }, ['b', 'e']],
    ['project source', { source: 'project' as const }, ['a', 'c', 'f']],
    ['plain source', { source: 'plain' as const }, []],
    ['scheduled only', { schedule: 'scheduled' as const }, ['a', 'b', 'd', 'e', 'f']],
    ['unscheduled only', { schedule: 'unscheduled' as const }, ['c']],
    ['title text, ignoring case', { text: 'ALP' }, ['b']],
    ['text with spaces around it', { text: '  zeta ' }, ['f']],
  ])('filters by %s', (_, patch, expected) => {
    expect(ids(filterEvents(items, query(patch), lanes, true))).toEqual(expected)
  })

  it('has no project origin, so own events are plain, outside a project with a group', () => {
    expect(ids(filterEvents(items, query({ source: 'plain' }), lanes, false))).toEqual(['a', 'c', 'f'])
    expect(filterEvents(items, query({ source: 'project' }), lanes, false)).toEqual([])
  })

  it('combines filters with AND', () => {
    expect(ids(filterEvents(items, query({ lane: 'l1', schedule: 'scheduled', text: 'a' }), lanes, true))).toEqual(['a', 'd'])
  })

  it('returns nothing when the text matches no title', () => {
    expect(filterEvents(items, query({ text: 'nope' }), lanes, true)).toEqual([])
  })
})

describe('sortEventList', () => {
  it('sorts by start, unscheduled last, ties by creation order', () => {
    expect(ids(sortEventList(items, 'date', lanes))).toEqual(['f', 'b', 'd', 'a', 'e', 'c'])
  })

  it('sorts by title, ignoring case', () => {
    expect(ids(sortEventList(items, 'title', lanes))).toEqual(['b', 'a', 'd', 'e', 'c', 'f'])
  })

  it('sorts by lane in lane order, unknown and missing lanes last, then by date', () => {
    expect(ids(sortEventList(items, 'lane', lanes))).toEqual(['d', 'a', 'b', 'f', 'e', 'c'])
  })

  it('does not change the input order', () => {
    const before = ids(items)
    sortEventList(items, 'title', lanes)
    expect(ids(items)).toEqual(before)
  })
})

describe('groupEvents', () => {
  it('returns one bucket with every event when ungrouped', () => {
    expect(groupEvents(items, 'none', lanes, true)).toEqual([{ key: 'all', items }])
  })

  it('returns no bucket for an empty ungrouped list', () => {
    expect(groupEvents([], 'none', lanes, true)).toEqual([])
  })

  it('groups by lane in lane order, skipping empty lanes and putting the none lane last', () => {
    const buckets = groupEvents(items, 'lane', lanes, true)
    expect(buckets.map((b) => b.key)).toEqual(['l1', 'l2', 'l3', NO_LANE])
    expect(buckets.map((b) => ids(b.items))).toEqual([['a', 'd'], ['b'], ['f'], ['c', 'e']])
  })

  it('groups by origin in a fixed order, skipping empty origins', () => {
    const buckets = groupEvents(items, 'origin', lanes, true)
    expect(buckets.map((b) => b.key)).toEqual(['overridden', 'inherited', 'project'])
    expect(buckets.map((b) => ids(b.items))).toEqual([['d'], ['b', 'e'], ['a', 'c', 'f']])
  })

  it('puts events without an origin in the plain bucket outside a project with a group', () => {
    const buckets = groupEvents(items, 'origin', lanes, false)
    expect(buckets.map((b) => b.key)).toEqual(['overridden', 'inherited', 'plain'])
    expect(buckets.map((b) => ids(b.items))).toEqual([['d'], ['b', 'e'], ['a', 'c', 'f']])
  })

  it('keeps the sorted order inside each bucket', () => {
    const sorted = sortEventList(items, 'title', lanes)
    const [lane1] = groupEvents(sorted, 'lane', lanes, true)
    expect(ids(lane1!.items)).toEqual(['a', 'd'])
  })
})

describe('arrangeEvents', () => {
  it('filters, sorts, then groups', () => {
    const buckets = arrangeEvents(items, query({ schedule: 'scheduled', sort: 'title', group: 'lane' }), lanes, true)
    expect(buckets.map((b) => ids(b.items))).toEqual([['a', 'd'], ['b'], ['f'], ['e']])
  })

  it('returns an empty list when the filters match nothing', () => {
    expect(arrangeEvents(items, query({ text: 'zzz', group: 'origin' }), lanes, true)).toEqual([])
  })
})

describe('calendar filter', () => {
  const mars = (id: string, title: string, start: EventDate | null, laneId: string | null) => {
    const item = ev(id, title, start, laneId)
    item.event.rulesetId = 'mars'
    return item
  }
  const calendarItems = [...items, mars('m1', 'Ares', d(3), 'l4'), mars('m2', 'Phobos', null, null)]
  const marsLanes: Lane[] = [...lanes, { rulesetId: 'mars', id: 'l4', name: '火星線', sort: 3, shape: 'circle', color: null, origin: 'own' }]

  it('keeps every event by default', () => {
    expect(ids(filterEvents(calendarItems, query(), marsLanes, true))).toHaveLength(calendarItems.length)
  })

  it('keeps only the events of the chosen calendar', () => {
    expect(ids(filterEvents(calendarItems, query({ calendar: 'mars' }), marsLanes, true))).toEqual(['m1', 'm2'])
  })

  it('counts a null ruleset as Gregorian', () => {
    expect(ids(filterEvents(calendarItems, query({ calendar: 'gregorian' }), marsLanes, true))).toEqual(['a', 'b', 'c', 'd', 'e', 'f'])
  })

  it('lists the calendars of lanes and events once each, Gregorian for null rulesets', () => {
    expect(calendarsOf(calendarItems, marsLanes)).toEqual(['gregorian', 'mars'])
    expect(calendarsOf([], [])).toEqual([])
  })
})
