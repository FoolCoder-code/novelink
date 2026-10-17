import { describe, expect, it } from 'vitest'
import { laneMark } from './lane'

describe('laneMark', () => {
  it('cycles own lanes through the design shapes by position', () => {
    expect(laneMark(0, 'own').shape).toBe('square')
    expect(laneMark(1, 'own').shape).toBe('circle')
    expect(laneMark(2, 'own').shape).toBe('hexagon')
    expect(laneMark(4, 'own').shape).toBe('square')
  })

  it('marks group lanes as read-only folders regardless of position', () => {
    expect(laneMark(0, 'group')).toEqual({ shape: 'folder', token: 'var(--ink-muted)' })
  })
})
