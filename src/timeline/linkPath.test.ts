import { describe, expect, it } from 'vitest'
import { linkPath } from './linkPath'

describe('linkPath', () => {
  it('leaves a core downward toward an event on a lower row and enters its top', () => {
    expect(linkPath({ x: 0, top: 0, bottom: 28, side: 'end' }, { x: 100, top: 38, bottom: 66, side: 'start' })).toBe('M 0 28 C 0 33, 100 33, 100 38')
  })

  it('leaves a core upward toward an event on a higher row and enters its bottom', () => {
    expect(linkPath({ x: 100, top: 38, bottom: 66, side: 'start' }, { x: 200, top: 0, bottom: 28, side: 'end' })).toBe('M 100 38 C 100 33, 200 33, 200 28')
  })

  it('joins two events on one row with a dip below them', () => {
    expect(linkPath({ x: 50, top: 0, bottom: 28, side: 'end' }, { x: 90, top: 0, bottom: 28, side: 'start' })).toBe('M 50 28 C 50 36, 90 36, 90 28')
  })
})
