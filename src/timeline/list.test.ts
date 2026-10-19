import { describe, expect, it } from 'vitest'
import type { EffectiveEvent, Event, EventDate } from '@/api/timeline'
import { sortEvents } from './list'

function item(id: string, title: string, createdAt: number, start: EventDate | null): EffectiveEvent {
  const event: Event = { rulesetId: null,
    id,
    title,
    laneId: null,
    start,
    end: null,
    precision: start ? 'year' : null,
    locationEntryId: null,
    sceneId: null,
    description: null,
    image: null,
    participants: [],
    createdAt,
    updatedAt: createdAt,
  }
  return { event, source: 'own', overriddenFields: [] }
}

const y = (year: number): EventDate => ({ year, month: null, day: null, hour: null })
const ids = (items: EffectiveEvent[]) => items.map((e) => e.event.id)

describe('sortEvents', () => {
  const items = [
    item('u1', 'Beta', 1, null),
    item('late', 'Alpha', 2, y(419)),
    item('early', 'Gamma', 3, y(415)),
    item('u2', 'Delta', 4, null),
  ]

  it('sorts by date with unscheduled events last in creation order', () => {
    expect(ids(sortEvents(items, 'date'))).toEqual(['early', 'late', 'u1', 'u2'])
  })

  it('sorts by title and by creation time', () => {
    expect(ids(sortEvents(items, 'title'))).toEqual(['late', 'u1', 'u2', 'early'])
    expect(ids(sortEvents(items, 'created'))).toEqual(['u1', 'late', 'early', 'u2'])
  })

  it('leaves the input array untouched', () => {
    const copy = [...items]
    sortEvents(items, 'date')
    expect(items).toEqual(copy)
  })
})
