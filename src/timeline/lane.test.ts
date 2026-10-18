import { describe, expect, it } from 'vitest'
import type { Lane } from '@/api/timeline'
import { isLaneNameTaken, laneMark } from './lane'

const lanes: Lane[] = [
  { id: 'a', name: 'Alpha', sort: 0, origin: 'own' },
  { id: 'g', name: '群組線', sort: 1, origin: 'group' },
]

describe('laneMark', () => {
  it('gives every own lane the same neutral dot', () => {
    expect(laneMark('own')).toEqual({ shape: 'dot', token: 'var(--ink-muted)' })
    expect(laneMark('own')).toEqual(laneMark('own'))
  })

  it('marks group lanes as read-only folders', () => {
    expect(laneMark('group')).toEqual({ shape: 'folder', token: 'var(--ink-muted)' })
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
    expect(isLaneNameTaken('caf\u00e9', [{ id: 'c', name: 'cafe\u0301', sort: 0, origin: 'own' }])).toBe(true)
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
