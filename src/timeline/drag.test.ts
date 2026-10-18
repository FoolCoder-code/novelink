import { describe, expect, it } from 'vitest'
import type { EffectiveEvent, Event, EventDate } from '@/api/timeline'
import {
  adjacentOwnLane,
  beginDrag,
  candidateSpan,
  cancelDrag,
  dateAtUnit,
  describeSpan,
  draftForSpan,
  dragResult,
  hitLane,
  keyboardAction,
  keyboardSpan,
  MAX_YEAR,
  planDragSave,
  rangeIssue,
  sameSpan,
  shiftDate,
  shiftSpan,
  trackDrag,
  unitOf,
  unitPx,
  type DragAxis,
  type Span,
} from './drag'
import { draftIssue, toInput } from './draft'
import { pxPerYear, type Scale } from './scale'

const d = (year: number, month: number | null = null, day: number | null = null, hour: number | null = null): EventDate => ({
  year,
  month,
  day,
  hour,
})

function axis(scale: Scale, zoom = 1): DragAxis {
  return { from: 415, pxPerYear: pxPerYear(scale) * zoom, scale }
}

function span(start: EventDate, end: EventDate | null = null): Span {
  return { start, end }
}

function stored(overrides: Partial<Event>, source: EffectiveEvent['source'] = 'own'): EffectiveEvent {
  const event: Event = {
    id: 'e1',
    title: '長期戰',
    laneId: 'l1',
    start: d(417, 3, 14),
    end: null,
    precision: 'day',
    locationEntryId: null,
    sceneId: null,
    description: null,
    image: null,
    participants: ['p1'],
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  }
  return { event, source, overriddenFields: [] }
}

describe('unitPx', () => {
  it('spaces one scale unit TICK_PX times the zoom', () => {
    expect(unitPx(axis('month'))).toBe(120)
    expect(unitPx(axis('quarter', 2))).toBe(240)
    expect(unitPx(axis('year', 0.5))).toBe(60)
  })
})

describe('unitOf and dateAtUnit', () => {
  it('counts months, quarters and years from year 0', () => {
    expect(unitOf(d(417, 3), 'month')).toBe(417 * 12 + 2)
    expect(unitOf(d(417, 5), 'quarter')).toBe(417 * 4 + 1)
    expect(unitOf(d(417, 5, 9, 4), 'year')).toBe(417)
    expect(unitOf(d(417), 'month')).toBe(417 * 12)
  })

  it('places a unit at its start, at that scale precision', () => {
    expect(dateAtUnit(417 * 4 + 2, 'quarter')).toEqual(d(417, 7))
    expect(dateAtUnit(417 * 12 + 11, 'month')).toEqual(d(417, 12))
    expect(dateAtUnit(417, 'year')).toEqual(d(417, null))
  })

  it('round-trips a unit index at every scale', () => {
    for (const scale of ['month', 'quarter', 'year'] as Scale[]) {
      for (let unit = -5; unit < 40; unit++) expect(unitOf(dateAtUnit(unit, scale), scale)).toBe(unit)
    }
  })
})

describe('shiftDate and shiftSpan', () => {
  it('shifts a year scale by years and keeps the month, day and hour', () => {
    expect(shiftDate(d(417, 3, 14, 5), 2, 'year')).toEqual(d(419, 3, 14, 5))
    expect(shiftDate(d(417, null), -1, 'year')).toEqual(d(416, null))
  })

  it('shifts month and quarter scales through the month count, carrying across years', () => {
    expect(shiftDate(d(417, 3), 10, 'month')).toEqual(d(418, 1))
    expect(shiftDate(d(417, 3), -3, 'month')).toEqual(d(416, 12))
    expect(shiftDate(d(417, 2, 20), 1, 'quarter')).toEqual(d(417, 5, 20))
    expect(shiftDate(d(417, null), 1, 'quarter')).toEqual(d(417, 4))
  })

  it('returns the date unchanged for zero units', () => {
    expect(shiftDate(d(417, 3, 14), 0, 'month')).toEqual(d(417, 3, 14))
  })

  it('shifts both ends together and leaves a point without an end', () => {
    expect(shiftSpan(span(d(417, 3), d(418, 1)), 1, 'month')).toEqual(span(d(417, 4), d(418, 2)))
    expect(shiftSpan(span(d(417, 3)), -1, 'month')).toEqual(span(d(417, 2), null))
  })
})

describe('candidateSpan for a move', () => {
  it('shifts by the nearest whole number of units at the current zoom', () => {
    const origin = span(d(417, 3), d(418, 1))
    expect(candidateSpan('move', origin, 0, axis('month'))).toEqual(origin)
    expect(candidateSpan('move', origin, 59, axis('month'))).toEqual(origin)
    expect(candidateSpan('move', origin, 119, axis('month'))).toEqual(span(d(417, 4), d(418, 2)))
    expect(candidateSpan('move', origin, 121, axis('month'))).toEqual(span(d(417, 4), d(418, 2)))
    expect(candidateSpan('move', origin, 240, axis('month', 2))).toEqual(span(d(417, 4), d(418, 2)))
    expect(candidateSpan('move', origin, -360, axis('month'))).toEqual(span(d(416, 12), d(417, 10)))
  })

  it('moves a point by the same units and keeps it a point', () => {
    expect(candidateSpan('move', span(d(417, null)), 240, axis('year'))).toEqual(span(d(419, null), null))
  })
})

describe('candidateSpan for a border', () => {
  it('snaps the moved start to the unit under the pointer', () => {
    const origin = span(d(417, 3), d(419, 1))
    expect(candidateSpan('start', origin, -360, axis('month'))).toEqual(span(d(416, 12), d(419, 1)))
    expect(candidateSpan('start', origin, 240, axis('month'))).toEqual(span(d(417, 5), d(419, 1)))
    expect(candidateSpan('start', origin, -59, axis('month'))).toEqual(origin)
    expect(candidateSpan('start', origin, -61, axis('month'))).toEqual(span(d(417, 2), d(419, 1)))
  })

  it('snaps the moved end to the nearest unit boundary, so a few pixels never lose a unit', () => {
    const origin = span(d(416), d(419))
    expect(candidateSpan('end', origin, -6, axis('year'))).toEqual(origin)
    expect(candidateSpan('end', origin, 59, axis('year'))).toEqual(origin)
    expect(candidateSpan('end', origin, 61, axis('year'))).toEqual(span(d(416), d(420)))
    expect(candidateSpan('end', origin, -61, axis('year'))).toEqual(span(d(416), d(418)))
    expect(candidateSpan('end', origin, 170, axis('year'))).toEqual(span(d(416), d(420)))
  })

  it('lets an end move before the start, which the caller then refuses', () => {
    const origin = span(d(417), d(419))
    expect(candidateSpan('end', origin, -360, axis('year'))).toEqual(span(d(417), d(416)))
  })

  it('does not resize a point', () => {
    const origin = span(d(417, 3))
    expect(candidateSpan('end', origin, 500, axis('month'))).toEqual(origin)
    expect(candidateSpan('start', origin, 500, axis('month'))).toEqual(origin)
  })
})

describe('keyboardSpan', () => {
  it('moves by whole units and keeps the finer fields', () => {
    expect(keyboardSpan('move', span(d(417, 3, 14), d(418, 1)), -1, 'month')).toEqual(span(d(417, 2, 14), d(417, 12)))
  })

  it('moves the end to the next unit and snaps it', () => {
    expect(keyboardSpan('end', span(d(417, 3), d(419, 3, 9)), 1, 'month')).toEqual(span(d(417, 3), d(419, 4)))
    expect(keyboardSpan('end', span(d(417, 3), d(418, 1)), -1, 'month')).toEqual(span(d(417, 3), d(417, 12)))
  })

  it('leaves a point alone when its end is asked to move', () => {
    expect(keyboardSpan('end', span(d(417)), 1, 'year')).toEqual(span(d(417)))
  })
})

describe('sameSpan', () => {
  it('compares both ends and treats a point as different from a range', () => {
    expect(sameSpan(span(d(417, 3), d(418)), span(d(417, 3), d(418)))).toBe(true)
    expect(sameSpan(span(d(417, 3), d(418)), span(d(417, 3), null))).toBe(false)
    expect(sameSpan(span(d(417, 3)), span(d(417, 4)))).toBe(false)
  })
})

describe('hitLane', () => {
  const lanes = [
    { laneId: 'own', own: true, top: 0, bottom: 56 },
    { laneId: 'group', own: false, top: 56, bottom: 112 },
  ]

  it('finds the lane whose band holds the pointer, marking own and group lanes', () => {
    expect(hitLane(10, lanes)).toEqual({ laneId: 'own', own: true })
    expect(hitLane(60, lanes)).toEqual({ laneId: 'group', own: false })
  })

  it('gives a shared edge to the lane below and nothing outside the bands', () => {
    expect(hitLane(56, lanes)).toEqual({ laneId: 'group', own: false })
    expect(hitLane(112, lanes)).toBeNull()
    expect(hitLane(-1, lanes)).toBeNull()
  })
})

describe('drag state machine', () => {
  const origin = span(d(417, 3), d(418, 1))
  const ax = axis('month')

  it('treats a pointer within the threshold as a click, and past it as a drag', () => {
    const start = beginDrag('e1', 'move', origin, 'l1', { x: 100, y: 10 })
    expect(trackDrag(start, { x: 104, y: 10 }, null).moved).toBe(false)
    expect(trackDrag(start, { x: 100, y: 15 }, null).moved).toBe(true)
    expect(trackDrag(start, { x: 103, y: 13 }, null).moved).toBe(true)
  })

  it('stays moved once it has passed the threshold, even when the pointer returns', () => {
    const moved = trackDrag(beginDrag('e1', 'move', origin, 'l1', { x: 100, y: 10 }), { x: 180, y: 10 }, null)
    expect(trackDrag(moved, { x: 100, y: 10 }, null).moved).toBe(true)
  })

  it('reports a click as unchanged', () => {
    const click = beginDrag('e1', 'move', origin, 'l1', { x: 100, y: 10 })
    expect(dragResult(click, ax)).toEqual({ span: origin, laneId: 'l1', changed: false })
  })

  it('moves the event to the own lane under the pointer', () => {
    const moved = trackDrag(beginDrag('e1', 'move', origin, 'l1', { x: 0, y: 0 }), { x: 130, y: 60 }, { laneId: 'l2', own: true })
    expect(moved.laneId).toBe('l2')
    expect(dragResult(moved, ax)).toEqual({ span: span(d(417, 4), d(418, 2)), laneId: 'l2', changed: true })
  })

  it('keeps the origin lane when the pointer is over a group lane, a gap or the unlaned row', () => {
    const start = beginDrag('e1', 'move', origin, 'l1', { x: 0, y: 0 })
    expect(trackDrag(start, { x: 10, y: 60 }, { laneId: 'g1', own: false }).laneId).toBe('l1')
    expect(trackDrag(start, { x: 10, y: 60 }, null).laneId).toBe('l1')
  })

  it('never changes lane while a border is dragged', () => {
    const start = beginDrag('e1', 'end', origin, 'l1', { x: 0, y: 0 })
    expect(trackDrag(start, { x: 200, y: 60 }, { laneId: 'l2', own: true }).laneId).toBe('l1')
  })

  it('reports a border drag as the resized span', () => {
    const resize = trackDrag(beginDrag('e1', 'end', origin, 'l1', { x: 0, y: 0 }), { x: 360, y: 0 }, null)
    expect(dragResult(resize, ax)).toEqual({ span: span(d(417, 3), d(418, 4)), laneId: 'l1', changed: true })
  })

  it('reports nothing changed when the snapped result equals the origin', () => {
    const resize = trackDrag(beginDrag('e1', 'start', origin, 'l1', { x: 0, y: 0 }), { x: 6, y: 0 }, null)
    expect(dragResult(resize, ax).changed).toBe(false)
  })

  it('cancels with the origin and no change, even after movement', () => {
    const moved = trackDrag(beginDrag('e1', 'move', origin, 'l1', { x: 0, y: 0 }), { x: 360, y: 60 }, { laneId: 'l2', own: true })
    const cancelled = cancelDrag(moved)
    expect(dragResult(cancelled, ax)).toEqual({ span: origin, laneId: 'l1', changed: false })
    expect(trackDrag(cancelled, { x: 0, y: 0 }, null)).toBe(cancelled)
  })
})

describe('rangeIssue', () => {
  it('passes years inside the limit and rejects the rest', () => {
    expect(rangeIssue(span(d(417), d(MAX_YEAR)))).toBeNull()
    expect(rangeIssue(span(d(-MAX_YEAR)))).toBeNull()
    expect(rangeIssue(span(d(100_000)))).not.toBeNull()
    expect(rangeIssue(span(d(MAX_YEAR + 1)))).not.toBeNull()
    expect(rangeIssue(span(d(-MAX_YEAR - 1)))).not.toBeNull()
    expect(rangeIssue(span(d(417), d(Number.NaN)))).not.toBeNull()
    expect(rangeIssue(span(d(417), d(2 ** 60)))).not.toBeNull()
  })
})

describe('draftForSpan', () => {
  it('carries the title, participants and links, and replaces the dates and lane', () => {
    const draft = draftForSpan(stored({}).event, span(d(418, 2), d(418, 9)), 'l2', 'month')
    expect(draft.title).toBe('長期戰')
    expect(draft.participants).toEqual(['p1'])
    expect(draft.start).toEqual(d(418, 2))
    expect(draft.end).toEqual(d(418, 9))
    expect(draft.laneId).toBe('l2')
  })

  it('keeps day precision while the start still has a day', () => {
    expect(draftForSpan(stored({}).event, span(d(418, 2, 1)), 'l1', 'month').precision).toBe('day')
  })

  it('falls back to the scale precision when the snapped start no longer has a day', () => {
    const draft = draftForSpan(stored({}).event, span(d(418, 2)), 'l1', 'month')
    expect(draft.precision).toBe('month')
    expect(draftIssue(draft)).toBeNull()
  })

  it('clears the end for a point and keeps the draft valid to save', () => {
    const draft = draftForSpan(stored({ precision: 'year' }).event, span(d(418)), 'l1', 'year')
    expect(draft.end.year).toBeNull()
    expect(toInput(draft).end).toBeNull()
  })

  it('reports an end before the start through the shared validation', () => {
    expect(draftIssue(draftForSpan(stored({}).event, span(d(418, 5), d(418, 2)), 'l1', 'month'))?.field).toBe('end')
  })
})

describe('planDragSave', () => {
  const input = (overrides: Partial<ReturnType<typeof toInput>>) => ({ ...toInput(draftForSpan(stored({}).event, span(d(418, 2)), 'l1', 'month')), ...overrides })

  it('updates an own event in place', () => {
    const plan = planDragSave(stored({}), input({}))
    expect(plan).toEqual({ kind: 'update', id: 'e1', input: input({}) })
  })

  it('overrides the date group when an inherited event moves', () => {
    const plan = planDragSave(stored({ laneId: 'l1' }, 'group'), input({ laneId: 'l1' }))
    expect(plan.kind).toBe('override')
    if (plan.kind !== 'override') return
    expect(plan.overrides.map((o) => o.field)).toEqual(['start', 'end', 'precision'])
    expect(plan.overrides[0].valueJson).toBe(JSON.stringify(input({}).start))
  })

  it('overrides only the lane when an inherited event changes lane alone', () => {
    const base = stored({}, 'group')
    const sameDates = { ...toInput(draftForSpan(base.event, span(d(417, 3, 14)), 'l1', 'month')), laneId: 'l9' }
    const plan = planDragSave(base, sameDates)
    expect(plan).toEqual({ kind: 'override', groupEventId: 'e1', overrides: [{ field: 'laneId', valueJson: '"l9"' }] })
  })

  it('writes no override when an inherited event is dropped where it was', () => {
    const base = stored({}, 'group')
    expect(planDragSave(base, toInput(draftForSpan(base.event, span(d(417, 3, 14)), 'l1', 'month')))).toEqual({
      kind: 'override',
      groupEventId: 'e1',
      overrides: [],
    })
  })
})

describe('keyboardAction', () => {
  it('maps Alt+arrows to move, end and lane steps', () => {
    expect(keyboardAction('ArrowLeft', true, false)).toEqual({ kind: 'move', units: -1 })
    expect(keyboardAction('ArrowRight', true, false)).toEqual({ kind: 'move', units: 1 })
    expect(keyboardAction('ArrowLeft', true, true)).toEqual({ kind: 'end', units: -1 })
    expect(keyboardAction('ArrowRight', true, true)).toEqual({ kind: 'end', units: 1 })
    expect(keyboardAction('ArrowUp', true, false)).toEqual({ kind: 'lane', delta: -1 })
    expect(keyboardAction('ArrowDown', true, false)).toEqual({ kind: 'lane', delta: 1 })
  })

  it('ignores plain arrows, other keys and Shift+Alt+Up/Down', () => {
    expect(keyboardAction('ArrowLeft', false, false)).toBeNull()
    expect(keyboardAction('ArrowUp', false, true)).toBeNull()
    expect(keyboardAction('ArrowUp', true, true)).toBeNull()
    expect(keyboardAction('a', true, false)).toBeNull()
  })
})

describe('adjacentOwnLane', () => {
  const own = ['a', 'b', 'c']

  it('steps to the neighbouring own lane and stops at the ends', () => {
    expect(adjacentOwnLane(own, 'b', 1)).toBe('c')
    expect(adjacentOwnLane(own, 'b', -1)).toBe('a')
    expect(adjacentOwnLane(own, 'c', 1)).toBeNull()
    expect(adjacentOwnLane(own, 'a', -1)).toBeNull()
  })

  it('starts from the nearest end for a lane that is not own, or no lane', () => {
    expect(adjacentOwnLane(own, null, 1)).toBe('a')
    expect(adjacentOwnLane(own, 'g1', -1)).toBe('c')
  })

  it('has no target without own lanes', () => {
    expect(adjacentOwnLane([], 'a', 1)).toBeNull()
  })
})

describe('describeSpan', () => {
  it('describes a range with its duration in scale units', () => {
    expect(describeSpan(span(d(417, 3), d(418, 1)), 'month')).toEqual([
      'Y417-03 → Y418-01 · 10 個月',
      'Y417-03 → Y418-01 · 10 months',
    ])
  })

  it('uses the scale word for quarters and years and the singular for one unit', () => {
    expect(describeSpan(span(d(417), d(419)), 'year')[0]).toBe('Y417 → Y419 · 2 年')
    expect(describeSpan(span(d(417, 1), d(417, 4)), 'quarter')[1]).toBe('Y417-01 → Y417-04 · 1 quarter')
  })

  it('describes a point by its date alone', () => {
    expect(describeSpan(span(d(417, 3)), 'month')).toEqual(['Y417-03', 'Y417-03'])
  })
})
