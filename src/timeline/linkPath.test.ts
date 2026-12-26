import { describe, expect, it } from 'vitest'
import { linkPath, type LinkAnchor } from './linkPath'

const at = (x: number, y: number, side: LinkAnchor['side'], turn?: number): LinkAnchor => ({ x, y, top: y - 14, bottom: y + 14, side, turn })

describe('linkPath', () => {
  it('starts and ends at the middle of the two sides', () => {
    const d = linkPath(at(100, 50, 'end'), at(300, 150, 'start'))
    expect(d.startsWith('M 100 50 ')).toBe(true)
    expect(d.endsWith(' 300 150')).toBe(true)
  })

  it('leaves an end to the right and enters a start from the left', () => {
    expect(linkPath(at(100, 50, 'end'), at(300, 150, 'start'))).toBe('M 100 50 C 200 50, 200 150, 300 150')
  })

  it('leaves a start to the left', () => {
    expect(linkPath(at(300, 50, 'start'), at(100, 150, 'end'))).toBe('M 300 50 C 200 50, 200 150, 100 150')
  })

  it('loops back through the row gap to a target behind the side it leaves', () => {
    // An end at 340 to a start at 262: out to the right, around, in from the left.
    expect(linkPath(at(340, 31, 'end'), at(262, 81, 'start'))).toBe('M 340 31 C 399 31, 203 81, 262 81')
  })

  it('bends at least a little even between sides almost on top of each other', () => {
    expect(linkPath(at(100, 50, 'end'), at(104, 52, 'end'))).toBe('M 100 50 C 120 50, 124 52, 104 52')
  })

  it('turns within the room before a name, toward the other row, then heads for the other end', () => {
    // An end at 46 with a name beside it, linked to a start above: out 7, turn up, clear the core's top, then curve.
    const d = linkPath(at(46, 151, 'end', 14), at(120, 31, 'start'))
    expect(d).toBe('M 46 151 H 53 Q 60 151, 60 144 V 133 C 60 82, 69 31, 120 31')
  })

  it('walks the same turn backward when the name is at the far end', () => {
    const d = linkPath(at(120, 31, 'start'), at(46, 151, 'end', 14))
    expect(d).toBe('M 120 31 C 69 31, 60 82, 60 133 V 144 Q 60 151, 53 151 H 46')
  })

  it('runs straight between an end and a later start on one row', () => {
    expect(linkPath(at(100, 50, 'end'), at(200, 50, 'start'))).toBe('M 100 50 C 150 50, 150 50, 200 50')
  })

  it('bows below the row between two sides on one row that do not face each other', () => {
    // Two starts: out to the left of each, under the cores, by enough that the curve clears their bottoms.
    expect(linkPath(at(100, 50, 'start'), at(200, 50, 'start'))).toBe('M 100 50 C 50 74, 150 74, 200 50')
    // An end to an earlier start loops under too.
    expect(linkPath(at(200, 50, 'end'), at(100, 50, 'start'))).toBe('M 200 50 C 250 74, 50 74, 100 50')
  })
})
