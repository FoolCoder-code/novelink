import { describe, expect, it } from 'vitest'
import type { Lane } from '@/api/timeline'
import { isLaneNameTaken, laneMark } from './lane'

const lanes: Lane[] = [
  { rulesetId: 'gregorian', id: 'a', name: 'Alpha', sort: 0, shape: 'circle', color: null, origin: 'own' },
  { rulesetId: 'gregorian', id: 'g', name: '群組線', sort: 1, shape: 'circle', color: null, origin: 'group' },
]

describe('laneMark', () => {
  it('draws an own lane with its shape and color', () => {
    expect(laneMark({ origin: 'own', shape: 'hexagon', color: '#a1b2c3' })).toEqual({
      folder: false,
      shape: 'hexagon',
      color: '#a1b2c3',
    })
  })

  it('keeps the neutral dot for a lane with no color', () => {
    expect(laneMark({ origin: 'own', shape: 'circle', color: null })).toEqual({
      folder: false,
      shape: 'circle',
      color: 'var(--ink-muted)',
    })
  })

  it('shows a group lane with the group appearance', () => {
    expect(laneMark({ origin: 'group', shape: 'diamond', color: 'entity-item' })).toEqual({
      folder: false,
      shape: 'diamond',
      color: 'entity-item',
    })
  })

  it('keeps the folder outline for a group lane with no color', () => {
    expect(laneMark({ origin: 'group', shape: 'circle', color: null })).toEqual({
      folder: true,
      shape: 'circle',
      color: 'var(--ink-muted)',
    })
  })
})

describe('isLaneNameTaken', () => {
  it('matches an exact duplicate, including a group lane', () => {
    expect(isLaneNameTaken('Alpha', lanes)).toBe(true)
    expect(isLaneNameTaken('群組線', lanes)).toBe(true)
  })

  it('ignores case', () => {
    expect(isLaneNameTaken('ALPHA', lanes)).toBe(true)
  })

  it('treats composed and decomposed forms as the same name', () => {
    expect(isLaneNameTaken('caf\u00e9', [{ rulesetId: 'gregorian', id: 'c', name: 'cafe\u0301', sort: 0, shape: 'circle', color: null, origin: 'own' }])).toBe(true)
  })

  it('ignores surrounding spaces', () => {
    expect(isLaneNameTaken('  Alpha \t', lanes)).toBe(true)
  })

  it('lets a lane keep its own name when it is renamed', () => {
    expect(isLaneNameTaken(' alpha ', lanes, 'a')).toBe(false)
    expect(isLaneNameTaken('群組線', lanes, 'a')).toBe(true)
  })

  it('accepts a free name', () => {
    expect(isLaneNameTaken('Beta', lanes)).toBe(false)
  })
})
