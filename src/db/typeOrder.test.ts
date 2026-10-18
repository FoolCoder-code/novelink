import { describe, expect, it } from 'vitest'
import type { EffectiveType } from '@/api/world'
import { arrangeTypes } from './typeOrder'

function type(id: string, systemKey: string | null = null): EffectiveType {
  return {
    entryType: { id, name: id, color: 'entity-character', shape: 'circle', sort: 0, systemKey, undeletable: systemKey !== null },
    source: 'own',
  }
}

const ids = (types: EffectiveType[]) => types.map((t) => t.entryType.id)

describe('arrangeTypes', () => {
  it('moves the event type to the top and keeps the other types in order', () => {
    const result = arrangeTypes([type('char'), type('event', 'event'), type('fac'), type('place')])
    expect(ids(result.types)).toEqual(['event', 'char', 'fac', 'place'])
    expect(result.pinnedCount).toBe(1)
  })

  it('reports no pinned types when there is no event type', () => {
    const result = arrangeTypes([type('char'), type('fac')])
    expect(ids(result.types)).toEqual(['char', 'fac'])
    expect(result.pinnedCount).toBe(0)
  })

  it('keeps an event type that is already first in place', () => {
    const result = arrangeTypes([type('event', 'event'), type('char')])
    expect(ids(result.types)).toEqual(['event', 'char'])
    expect(result.pinnedCount).toBe(1)
  })

  it('does not pin a type by its name or a non-event system key', () => {
    const result = arrangeTypes([type('char'), type('named-event'), type('other', 'other')])
    expect(ids(result.types)).toEqual(['char', 'named-event', 'other'])
    expect(result.pinnedCount).toBe(0)
  })

  it('returns an empty list for no types', () => {
    expect(arrangeTypes([])).toEqual({ types: [], pinnedCount: 0 })
  })
})
