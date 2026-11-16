import { describe, expect, it } from 'vitest'
import { describeFaults, layoutFaults, type ElementFact, type PageFacts } from './layoutChecks'

const free = { left: null, right: null, top: null, bottom: null }
const inView = { left: 0, right: 1000, top: 0, bottom: 700 }

function element(overrides: Partial<ElementFact> = {}): ElementFact {
  return { id: 'button "Save"', left: 10, top: 10, right: 90, bottom: 40, limit: inView, singleLine: true, lines: 1, ...overrides }
}

function page(elements: ElementFact[], documentWidth = 1000): PageFacts {
  return { viewport: { width: 1000, height: 700 }, documentWidth, elements }
}

describe('layoutFaults', () => {
  it('finds nothing in a page that fits', () => {
    expect(layoutFaults(page([element()]))).toEqual([])
  })

  it.each([
    ['right', { right: 1040 }],
    ['left', { left: -30 }],
    ['bottom', { bottom: 760 }],
    ['top', { top: -20 }],
  ])('flags an element that crosses the %s edge', (_side, box) => {
    const faults = layoutFaults(page([element(box)]))
    expect(faults).toHaveLength(1)
    expect(faults[0]).toMatchObject({ check: 'outside', id: 'button "Save"' })
  })

  it('allows one pixel of rounding and flags two', () => {
    expect(layoutFaults(page([element({ right: 1001 })]))).toEqual([])
    expect(layoutFaults(page([element({ right: 1002 })]))).toHaveLength(1)
  })

  it('ignores an element that lies fully outside its box, because nothing of it shows', () => {
    expect(layoutFaults(page([element({ left: 300, right: 340, limit: { ...inView, left: 464 } })]))).toEqual([])
    expect(layoutFaults(page([element({ left: 1300, right: 1340 })]))).toEqual([])
  })

  it('still flags an element that is cut by the edge of its box', () => {
    expect(layoutFaults(page([element({ left: 440, right: 500, limit: { ...inView, left: 464 } })]))).toHaveLength(1)
  })

  it('skips a side that a scrolling ancestor makes reachable', () => {
    expect(layoutFaults(page([element({ right: 1400, limit: { ...free, left: 0 } })]))).toEqual([])
  })

  it('flags a page that scrolls sideways', () => {
    const faults = layoutFaults(page([], 1180))
    expect(faults).toHaveLength(1)
    expect(faults[0]).toMatchObject({ check: 'page-scrolls-sideways' })
  })

  it('flags a control that wraps onto a second line', () => {
    const faults = layoutFaults(page([element({ lines: 2 })]))
    expect(faults).toHaveLength(1)
    expect(faults[0]).toMatchObject({ check: 'wrap', id: 'button "Save"' })
  })

  it('lets text that is not a single-line control wrap', () => {
    expect(layoutFaults(page([element({ singleLine: false, lines: 4 })]))).toEqual([])
  })

  it('reports every fault in page order', () => {
    const faults = layoutFaults(page([element({ id: 'a', right: 1200 }), element({ id: 'b', lines: 3 })], 1200))
    expect(faults.map((f) => `${f.check}:${f.id}`)).toEqual(['page-scrolls-sideways:page', 'outside:a', 'wrap:b'])
  })
})

describe('describeFaults', () => {
  it('says nothing is wrong when there are no faults', () => {
    expect(describeFaults([])).toBe('no layout faults')
  })

  it('lists the first faults and counts the rest', () => {
    const faults = Array.from({ length: 5 }, (_, i) => ({ check: 'wrap' as const, id: `b${i}`, detail: 'wraps to 2 lines' }))
    const text = describeFaults(faults, 2)
    expect(text).toContain('b0')
    expect(text).toContain('b1')
    expect(text).not.toContain('b2')
    expect(text).toContain('3 more')
  })
})
