import { describe, expect, it } from 'vitest'
import { alignmentFaults, describeFaults, layoutFaults, overlapFaults, sameKindFaults, type AlignmentFact, type ComponentFact, type ElementFact, type PageFacts } from './layoutChecks'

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

function text(id: string, nid: number, texts: ElementFact['texts'], overrides: Partial<ElementFact> = {}): ElementFact {
  return { ...element({ id, singleLine: false }), nid, ancestors: [], texts, ...overrides }
}
const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom })

describe('overlapFaults', () => {
  it('flags two unrelated elements whose text collides', () => {
    const faults = overlapFaults([text('a', 1, [box(10, 10, 90, 26)]), text('b', 2, [box(60, 14, 140, 30)])])
    expect(faults).toHaveLength(1)
    expect(faults[0]).toMatchObject({ check: 'overlap' })
    expect(faults[0].id).toContain('a')
    expect(faults[0].id).toContain('b')
  })

  it('reports one fault per pair even when several lines collide', () => {
    const lines = [box(10, 10, 90, 26), box(10, 30, 90, 46)]
    expect(overlapFaults([text('a', 1, lines), text('b', 2, lines)])).toHaveLength(1)
  })

  it('does not flag text boxes that only touch', () => {
    expect(overlapFaults([text('a', 1, [box(10, 10, 50, 26)]), text('b', 2, [box(50, 10, 90, 26)])])).toEqual([])
  })

  it('does not flag an overlap under the tolerance', () => {
    expect(overlapFaults([text('a', 1, [box(10, 10, 50, 26)]), text('b', 2, [box(48, 24, 90, 40)])])).toEqual([])
  })

  it('does not flag an element and its own descendant', () => {
    const parent = text('parent', 1, [box(10, 10, 90, 26)])
    const child = text('child', 2, [box(20, 12, 80, 24)], { ancestors: [1] })
    expect(overlapFaults([parent, child])).toEqual([])
  })

  it('does not flag an overlap that is declared as layering', () => {
    const base = text('button', 1, [box(10, 10, 90, 26)])
    const badge = text('badge', 2, [box(80, 8, 96, 24)], { layered: true })
    expect(overlapFaults([base, badge])).toEqual([])
  })

  it('flags a control that something unrelated covers', () => {
    const covered = text('button "Save"', 1, [], { control: true, coveredBy: 'div "Tooltip"' })
    const faults = overlapFaults([covered])
    expect(faults).toHaveLength(1)
    expect(faults[0]).toMatchObject({ check: 'overlap', id: 'button "Save"' })
    expect(faults[0].detail).toContain('Tooltip')
  })

  it('does not flag a covered control when the control is layered', () => {
    expect(overlapFaults([text('x', 1, [], { control: true, coveredBy: 'y', layered: true })])).toEqual([])
  })

  it('does not flag a control that nothing covers', () => {
    expect(overlapFaults([text('x', 1, [], { control: true, coveredBy: null })])).toEqual([])
  })
})

function component(id: string, overrides: Partial<ComponentFact> = {}): ComponentFact {
  return {
    id, kind: 'button', size: '', height: 32, paddingLeft: 16, paddingRight: 16, paddingTop: 0, paddingBottom: 0, fontSize: 14, radius: 2,
    ...overrides,
  }
}

describe('sameKindFaults', () => {
  it('finds nothing when components of one kind match', () => {
    expect(sameKindFaults([component('a'), component('b'), component('c')])).toEqual([])
  })

  it('flags the odd one out against the majority', () => {
    const faults = sameKindFaults([component('a'), component('b'), component('odd', { height: 40 })])
    expect(faults).toHaveLength(1)
    expect(faults[0]).toMatchObject({ check: 'same-kind', id: 'odd' })
    expect(faults[0].detail).toContain('height')
  })

  it('lets a flowing container differ in height, since its content sets it, but still compares its padding', () => {
    expect(sameKindFaults([component('a', { flow: true }), component('b', { flow: true, height: 200 })])).toEqual([])
    const faults = sameKindFaults([component('a', { flow: true }), component('b', { flow: true }), component('c', { flow: true, paddingLeft: 24 })])
    expect(faults).toHaveLength(1)
    expect(faults[0].detail).toContain('paddingLeft')
  })

  it('allows a pixel of rounding', () => {
    expect(sameKindFaults([component('a'), component('b', { height: 33 })])).toEqual([])
    expect(sameKindFaults([component('a'), component('b', { height: 34 })])).toHaveLength(1)
  })

  it.each([
    ['paddingLeft', { paddingLeft: 24 }],
    ['paddingRight', { paddingRight: 24 }],
    ['paddingTop', { paddingTop: 6 }],
    ['paddingBottom', { paddingBottom: 6 }],
    ['fontSize', { fontSize: 16 }],
    ['radius', { radius: 8 }],
  ])('flags a difference in %s', (name, change) => {
    const faults = sameKindFaults([component('a'), component('b'), component('odd', change)])
    expect(faults).toHaveLength(1)
    expect(faults[0].detail).toContain(name)
  })

  it('compares only components of the same kind', () => {
    expect(sameKindFaults([component('a'), component('field', { kind: 'input', height: 40 })])).toEqual([])
  })

  it('compares only components of the same size', () => {
    expect(sameKindFaults([component('a'), component('small', { size: 'sm', height: 24 })])).toEqual([])
  })

  it('names every differing property of one component in a single fault', () => {
    const faults = sameKindFaults([component('a'), component('b'), component('odd', { height: 40, radius: 8 })])
    expect(faults).toHaveLength(1)
    expect(faults[0].detail).toContain('height')
    expect(faults[0].detail).toContain('radius')
  })
})

describe('layoutFaults with the new checks', () => {
  it('includes overlap and same-kind faults when the page reports them', () => {
    const facts: PageFacts = {
      ...page([text('a', 1, [box(10, 10, 90, 26)]), text('b', 2, [box(60, 14, 140, 30)])]),
      components: [component('a'), component('b'), component('odd', { height: 40 })],
    }
    expect(layoutFaults(facts).map((f) => f.check).sort()).toEqual(['overlap', 'same-kind'])
  })
})

function aligned(id: string, centerX: number, referenceX: number | null, kind: AlignmentFact['kind'] = 'marker'): AlignmentFact {
  return { id, kind, at: 10, centerX, referenceX }
}

describe('alignmentFaults', () => {
  it('finds nothing when each subject sits on its reference', () => {
    expect(alignmentFaults([aligned('a', 120, 120), aligned('b', 240, 240)])).toEqual([])
  })

  it('allows a pixel and flags more', () => {
    expect(alignmentFaults([aligned('a', 121, 120)])).toEqual([])
    const faults = alignmentFaults([aligned('a', 122.5, 120)])
    expect(faults).toHaveLength(1)
    expect(faults[0]).toMatchObject({ check: 'misaligned', id: 'a' })
    expect(faults[0].detail).toContain('2.5')
  })

  it('flags a subject that is off in either direction', () => {
    expect(alignmentFaults([aligned('left', 100, 120), aligned('right', 140, 120)])).toHaveLength(2)
  })

  it('skips a subject that has no reference', () => {
    expect(alignmentFaults([aligned('lonely', 300, null)])).toEqual([])
  })

  it('flags a pulse peak that is off its marker and says so', () => {
    const faults = alignmentFaults([aligned('peak', 130, 120, 'peak')])
    expect(faults).toHaveLength(1)
    expect(faults[0].detail).toContain('marker')
  })

  it('says tick for a marker', () => {
    expect(alignmentFaults([aligned('m', 130, 120)])[0].detail).toContain('tick')
  })

  it('is part of layoutFaults when the page reports alignment', () => {
    const facts: PageFacts = { ...page([]), alignment: [aligned('m', 130, 120)] }
    expect(layoutFaults(facts).map((f) => f.check)).toEqual(['misaligned'])
  })
})
