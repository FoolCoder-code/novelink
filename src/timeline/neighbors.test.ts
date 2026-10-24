import { describe, expect, it } from 'vitest'
import type { EffectiveEvent, EventDate, Lane } from '@/api/timeline'
import { laneNeighbors } from './neighbors'

const day = (year: number, month: number, dayOfMonth: number): EventDate => ({ year, month, day: dayOfMonth, hour: null })

function ev(id: string, start: EventDate | null, laneId: string | null, source: EffectiveEvent['source'] = 'own'): EffectiveEvent {
  const event = { rulesetId: null,
    id,
    title: id,
    laneId,
    start,
    end: null,
    precision: start ? 'day' : null,
    locationEntryId: null,
    sceneId: null,
    description: null,
    image: null,
    participants: [],
    createdAt: 0,
    updatedAt: 0,
  } as EffectiveEvent['event']
  return { event, source, overriddenFields: [] }
}

const noneHidden = () => false
const ids = (item: EffectiveEvent | null) => item?.event.id ?? null
/** Every non-null lane id in the events becomes a known lane, unless the test passes its own list. */
const knownLanes = (events: EffectiveEvent[]): Lane[] =>
  [...new Set(events.map((e) => e.event.laneId).filter((id): id is string => id !== null))].map((id) => ({ id }) as Lane)
const around = (events: EffectiveEvent[], selectedId: string, hidden: (laneId: string) => boolean = noneHidden, lanes = knownLanes(events)) => {
  const { previous, next } = laneNeighbors(events, selectedId, lanes, hidden)
  return [ids(previous), ids(next)]
}

describe('laneNeighbors', () => {
  it('finds the nearest earlier and later event on the same lane', () => {
    const events = [ev('a', day(2000, 1, 1), 'l1'), ev('b', day(2000, 3, 1), 'l1'), ev('c', day(2000, 6, 1), 'l1')]
    expect(around(events, 'b')).toEqual(['a', 'c'])
  })

  it('ignores events on other lanes', () => {
    const events = [ev('a', day(2000, 1, 1), 'l2'), ev('b', day(2000, 2, 1), 'l1'), ev('c', day(2000, 3, 1), 'l2')]
    expect(around(events, 'b')).toEqual([null, null])
  })

  it('returns null at the first and last event of the lane', () => {
    const events = [ev('a', day(2000, 1, 1), 'l1'), ev('b', day(2000, 2, 1), 'l1')]
    expect(around(events, 'a')).toEqual([null, 'b'])
    expect(around(events, 'b')).toEqual(['a', null])
  })

  it('sorts by start regardless of input order', () => {
    const events = [ev('c', day(2003, 1, 1), 'l1'), ev('a', day(2001, 1, 1), 'l1'), ev('b', day(2002, 1, 1), 'l1')]
    expect(around(events, 'b')).toEqual(['a', 'c'])
  })

  it('orders events that share a start by id, so each one is reachable', () => {
    const events = [ev('m', day(2000, 5, 5), 'l1'), ev('k', day(2000, 5, 5), 'l1'), ev('p', day(2000, 5, 5), 'l1')]
    expect(around(events, 'k')).toEqual([null, 'm'])
    expect(around(events, 'm')).toEqual(['k', 'p'])
    expect(around(events, 'p')).toEqual(['m', null])
  })

  it('does not depend on the order of the input for equal starts', () => {
    const forward = [ev('a', day(2000, 5, 5), 'l1'), ev('b', day(2000, 5, 5), 'l1')]
    const backward = [...forward].reverse()
    expect(around(forward, 'a')).toEqual(around(backward, 'a'))
    expect(around(forward, 'b')).toEqual(['a', null])
  })

  it('treats a range by its start', () => {
    const range = { ...ev('r', day(2000, 2, 1), 'l1') }
    range.event = { ...range.event, end: day(2000, 9, 1) }
    const events = [ev('a', day(2000, 1, 1), 'l1'), range, ev('c', day(2000, 4, 1), 'l1')]
    expect(around(events, 'r')).toEqual(['a', 'c'])
  })

  it('includes group events on a group lane', () => {
    const events = [ev('own', day(2000, 1, 1), 'g1', 'own'), ev('grp', day(2000, 2, 1), 'g1', 'group'), ev('o2', day(2000, 3, 1), 'g1', 'own')]
    expect(around(events, 'grp')).toEqual(['own', 'o2'])
  })

  it('skips events on hidden lanes', () => {
    const events = [ev('a', day(2000, 1, 1), 'l1'), ev('x', day(2000, 1, 15), 'h'), ev('b', day(2000, 2, 1), 'l1'), ev('y', day(2000, 2, 15), 'h'), ev('c', day(2000, 3, 1), 'l1')]
    expect(around(events, 'b', (laneId) => laneId === 'h')).toEqual(['a', 'c'])
  })

  it('returns no neighbours when the selected event sits on a hidden lane', () => {
    const events = [ev('a', day(2000, 1, 1), 'h'), ev('b', day(2000, 2, 1), 'h')]
    expect(around(events, 'a', (laneId) => laneId === 'h')).toEqual([null, null])
  })

  it('treats events without a lane as one lane', () => {
    const events = [ev('a', day(2000, 1, 1), null), ev('b', day(2000, 2, 1), null), ev('c', day(2000, 3, 1), 'l1')]
    expect(around(events, 'b')).toEqual(['a', null])
  })

  it('treats an event whose lane is unknown as unassigned', () => {
    const events = [ev('a', day(2000, 1, 1), 'gone'), ev('b', day(2000, 2, 1), null), ev('c', day(2000, 3, 1), null)]
    const lanes = [{ id: 'l1' } as Lane]
    const aroundWith = (selectedId: string) => {
      const { previous, next } = laneNeighbors(events, selectedId, lanes, noneHidden)
      return [ids(previous), ids(next)]
    }
    expect(aroundWith('b')).toEqual(['a', 'c'])
    expect(aroundWith('a')).toEqual([null, 'b'])
  })

  it('excludes unscheduled events from the lane and cannot select one', () => {
    const events = [ev('a', day(2000, 1, 1), 'l1'), ev('u', null, 'l1'), ev('c', day(2000, 3, 1), 'l1')]
    expect(around(events, 'a')).toEqual([null, 'c'])
    expect(around(events, 'u')).toEqual([null, null])
  })

  it('returns no neighbours for a missing selection or an unknown id', () => {
    const events = [ev('a', day(2000, 1, 1), 'l1')]
    expect(around(events, 'zzz')).toEqual([null, null])
  })

  it('returns no neighbours for an empty list', () => {
    expect(around([], 'a')).toEqual([null, null])
  })
})
