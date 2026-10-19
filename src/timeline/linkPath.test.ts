import { describe, expect, it } from 'vitest'
import { linkPath } from './linkPath'

describe('linkPath', () => {
  it('runs from the start to the end of the same row as a straight curve', () => {
    expect(linkPath({ x: 0, y: 10, side: 'end' }, { x: 100, y: 10, side: 'start' })).toBe('M 0 10 C 50 10, 50 10, 100 10')
  })

  it('leaves a start side toward the left and enters an end side from the right', () => {
    const d = linkPath({ x: 100, y: 0, side: 'start' }, { x: 200, y: 40, side: 'end' })
    expect(d).toBe('M 100 0 C 50 0, 250 40, 200 40')
  })

  it('keeps a short link curving out by at least 24 px', () => {
    expect(linkPath({ x: 50, y: 0, side: 'end' }, { x: 52, y: 30, side: 'start' })).toBe('M 50 0 C 74 0, 28 30, 52 30')
  })
})
