import { describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { EffectiveEvent, Event, EventDate, Precision } from '@/api/timeline'
import { compareDates, indexAt, precisionFits } from './date'
import {
  clampDraftSpan,
  draftDragResult,
  draftSpan,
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
  keptPrecision,
  MAX_YEAR,
  planDragSave,
  clampToViewport,
  createKeyedGate,
  rangeIssue,
  sameSpan,
  scheduleDate,
  shiftDate,
  shiftSpan,
  trackDrag,
  withKeepFine,
  type DragAxis,
  type DragKind,
  type Span,
} from './drag'
import { draftIssue, emptyDraft, toInput, type SavePlan } from './draft'
import { GREGORIAN } from './rulesetMath'
import { pxPerYear, ticksPerYear, unitOfDate, type Scale } from './scale'

setActivePinia(createPinia())


const d = (year: number, month: number | null = null, day: number | null = null, hour: number | null = null): EventDate => ({
  year,
  month,
  day,
  hour,
})

function unitWidth(scale: Scale): number {
  return pxPerYear(scale) / ticksPerYear(scale)
}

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
    rulesetId: 'gregorian',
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

describe('dateAtUnit', () => {
  it('returns a complete date at the start of the unit, filling every finer slot', () => {
    expect(dateAtUnit(417, 'year')).toEqual(d(417, 1, 1, 0))
    expect(dateAtUnit(417 * 12 + 11, 'month')).toEqual(d(417, 12, 1, 0))
    expect(dateAtUnit(indexAt(d(417, 3, 14), 'day'), 'day')).toEqual(d(417, 3, 14, 0))
    expect(dateAtUnit(indexAt(d(417, 3, 14, 5), 'hour'), 'hour')).toEqual(d(417, 3, 14, 5))
  })

  it('keeps the finer fields of a given date and fills only what it lacks', () => {
    expect(dateAtUnit(417 * 12 + 3, 'month', d(417, 3, 17, 9))).toEqual(d(417, 4, 17, 9))
    expect(dateAtUnit(417 * 12 + 3, 'month', d(417, 3))).toEqual(d(417, 4, 1, 0))
    expect(dateAtUnit(indexAt(d(417, 4, 1), 'day'), 'day', d(417, 1, 1, 9))).toEqual(d(417, 4, 1, 9))
  })

  it('clamps a kept day to the length of the target month', () => {
    expect(dateAtUnit(416 * 12 + 1, 'month', d(416, 1, 31, 9))).toEqual(d(416, 2, 29, 9))
    expect(dateAtUnit(417 * 12 + 1, 'month', d(417, 1, 31, 9))).toEqual(d(417, 2, 28, 9))
    expect(dateAtUnit(417 * 12 + 3, 'month', d(417, 1, 31))).toEqual(d(417, 4, 30, 0))
    expect(dateAtUnit(417 * 1, 'year', d(416, 2, 29, 9))).toEqual(d(417, 2, 28, 9))
  })

  it('round-trips every unit of the coarse scales', () => {
    for (const scale of ['month', 'year'] as Scale[]) {
      for (let unit = -5; unit < 40; unit++) expect(unitOfDate(dateAtUnit(unit, scale), scale)).toBe(unit)
    }
  })

  it('round-trips the fine scales across the Gregorian month lengths', () => {
    expect(dateAtUnit(indexAt(d(417, 2, 6), 'day'), 'day')).toEqual(d(417, 2, 6, 0))
    expect(dateAtUnit(indexAt(d(417, 2, 28), 'day'), 'day')).toEqual(d(417, 2, 28, 0))
    expect(dateAtUnit(indexAt(d(416, 2, 29, 7), 'hour'), 'hour')).toEqual(d(416, 2, 29, 7))
    expect(unitOfDate(dateAtUnit(indexAt(d(417, 2, 28, 7), 'hour'), 'hour'), 'hour')).toBe(indexAt(d(417, 2, 28, 7), 'hour'))
  })
})

describe('shiftDate and shiftSpan', () => {
  it('fills the finer slots of a shifted date in every scale', () => {
    const from = d(417, 3, 17, 9)
    expect(shiftDate(from, 1, 'hour')).toEqual(d(417, 3, 17, 10))
    expect(shiftDate(from, 1, 'day')).toEqual(d(417, 3, 18, 0))
    expect(shiftDate(from, 1, 'month')).toEqual(d(417, 4, 1, 0))
    expect(shiftDate(from, 1, 'year')).toEqual(d(418, 1, 1, 0))
  })

  it('keeps every finer unit a scale leaves when asked', () => {
    const from = d(417, 3, 17, 9)
    expect(shiftDate(from, 1, 'hour', true)).toEqual(d(417, 3, 17, 10))
    expect(shiftDate(from, 1, 'day', true)).toEqual(d(417, 3, 18, 9))
    expect(shiftDate(from, 1, 'month', true)).toEqual(d(417, 4, 17, 9))
    expect(shiftDate(from, 1, 'year', true)).toEqual(d(418, 3, 17, 9))
  })

  it('carries month shifts across years', () => {
    expect(shiftDate(d(417, 3), 10, 'month')).toEqual(d(418, 1, 1, 0))
    expect(shiftDate(d(417, 3), -3, 'month')).toEqual(d(416, 12, 1, 0))
    expect(shiftDate(d(417, 3), -1, 'year')).toEqual(d(416, 1, 1, 0))
  })

  it('clamps a kept day that the target month does not have', () => {
    expect(shiftDate(d(417, 1, 31), 1, 'month', true)).toEqual(d(417, 2, 28, 0))
    expect(shiftDate(d(417, 3, 31), 1, 'month', true)).toEqual(d(417, 4, 30, 0))
  })

  it('shifts both ends together and leaves a point without an end', () => {
    expect(shiftSpan(span(d(417, 3), d(418, 1)), 1, 'month')).toEqual(span(d(417, 4, 1, 0), d(418, 2, 1, 0)))
    expect(shiftSpan(span(d(417, 3, 9)), -1, 'month', true)).toEqual(span(d(417, 2, 9, 0), null))
  })
})

describe('candidateSpan for a move', () => {
  const origin = span(d(417, 3), d(418, 1))

  it('shifts by the nearest whole number of units and fills the finer slots', () => {
    expect(candidateSpan('move', origin, 119, axis('month'))).toEqual(span(d(417, 4, 1, 0), d(418, 2, 1, 0)))
    expect(candidateSpan('move', origin, 121, axis('month'))).toEqual(span(d(417, 4, 1, 0), d(418, 2, 1, 0)))
    expect(candidateSpan('move', origin, 240, axis('month', 2))).toEqual(span(d(417, 4, 1, 0), d(418, 2, 1, 0)))
    expect(candidateSpan('move', origin, -360, axis('month'))).toEqual(span(d(416, 12, 1, 0), d(417, 10, 1, 0)))
  })

  it('keeps the finer units of both ends when the modifier is held', () => {
    const fine = span(d(417, 3, 17, 9), d(418, 1, 5, 6))
    expect(candidateSpan('move', fine, 119, axis('month'), true)).toEqual(span(d(417, 4, 17, 9), d(418, 2, 5, 6)))
  })

  it('clamps the held day to the target month', () => {
    expect(candidateSpan('move', span(d(417, 1, 31, 9)), 120, axis('month'), true)).toEqual(span(d(417, 2, 28, 9)))
  })

  it('moves by one unit per scale', () => {
    const start = span(d(417, 3, 17, 9))
    expect(candidateSpan('move', start, 120, axis('hour'))).toEqual(span(d(417, 3, 17, 10)))
    expect(candidateSpan('move', start, 120, axis('day'))).toEqual(span(d(417, 3, 18, 0)))
    expect(candidateSpan('move', start, 120, axis('year'))).toEqual(span(d(418, 1, 1, 0)))
  })

  it('completes the origin without moving it when the pointer moves less than one unit', () => {
    const fine = span(d(417, 3, 17, 9), d(418, 1, 5, 6))
    expect(candidateSpan('move', fine, 59, axis('month'))).toEqual(span(d(417, 3, 17, 9), d(418, 1, 5, 6)))
    expect(candidateSpan('move', span(d(417, 3, 14)), 10, axis('month'))).toEqual(span(d(417, 3, 14, 0)))
  })

  it('moves a point by the same units and keeps it a point', () => {
    expect(candidateSpan('move', span(d(417, null)), 240, axis('year'))).toEqual(span(d(419, 1, 1, 0), null))
  })
})

describe('candidateSpan follows the exact calendar under the pointer', () => {
  it('moves to the boundary that is nearest in days, not in average months', () => {
    expect(candidateSpan('move', span(d(417, 2, 1)), 175, axis('month'))).toEqual(span(d(417, 4, 1, 0)))
  })

  it('does not move on a click in the middle of a month', () => {
    expect(candidateSpan('move', span(d(417, 3, 20)), 0, axis('month'))).toEqual(span(d(417, 3, 20, 0)))
  })
})

describe('candidateSpan for a border', () => {
  it('snaps the moved start to the unit under the pointer and completes the end', () => {
    const origin = span(d(417, 3), d(419, 1))
    expect(candidateSpan('start', origin, -360, axis('month'))).toEqual(span(d(416, 12, 1, 0), d(419, 1, 1, 0)))
    expect(candidateSpan('start', origin, 240, axis('month'))).toEqual(span(d(417, 5, 1, 0), d(419, 1, 1, 0)))
    expect(candidateSpan('start', origin, -59, axis('month'))).toEqual(span(d(417, 2, 1, 0), d(419, 1, 1, 0)))
    expect(candidateSpan('start', origin, -61, axis('month'))).toEqual(span(d(417, 2, 1, 0), d(419, 1, 1, 0)))
  })

  it('snaps the moved end to the nearest unit boundary, so a few pixels never lose a unit', () => {
    const origin = span(d(416), d(419))
    expect(candidateSpan('end', origin, -6, axis('year'))).toEqual(span(d(416, 1, 1, 0), d(419, 1, 1, 0)))
    expect(candidateSpan('end', origin, 59, axis('year'))).toEqual(span(d(416, 1, 1, 0), d(419, 1, 1, 0)))
    expect(candidateSpan('end', origin, 61, axis('year'))).toEqual(span(d(416, 1, 1, 0), d(420, 1, 1, 0)))
    expect(candidateSpan('end', origin, -61, axis('year'))).toEqual(span(d(416, 1, 1, 0), d(418, 1, 1, 0)))
  })

  it('keeps the finer units of the dragged edge when the modifier is held', () => {
    const origin = span(d(417, 3, 17, 9), d(418, 1, 5, 6))
    expect(candidateSpan('start', origin, -120, axis('month'), true)).toEqual(span(d(417, 2, 17, 9), d(418, 1, 5, 6)))
    expect(candidateSpan('end', origin, 120, axis('month'))).toEqual(span(d(417, 3, 17, 9), d(418, 2, 1, 0)))
  })

  it('does not change a border that snaps to its own unit, and never drops the fine units it has', () => {
    const origin = span(d(417, 3, 17, 9), d(418, 1, 5, 6))
    expect(candidateSpan('start', origin, 30, axis('month'))).toEqual(span(d(417, 3, 17, 9), d(418, 1, 5, 6)))
  })

  it('lets an end move before the start, which the caller then refuses', () => {
    // Y417 through Y419 stops at Y420; four years back it stops at Y416, so its last year is Y415.
    expect(candidateSpan('end', span(d(417), d(419)), -480, axis('year'))).toEqual(span(d(417, 1, 1, 0), d(415, 1, 1, 0)))
  })

  it('keeps the start year when the end edge lands on the start', () => {
    expect(candidateSpan('end', span(d(417), d(419)), -360, axis('year'))).toEqual(span(d(417, 1, 1, 0), d(417, 1, 1, 0)))
  })

})

describe('keyboardSpan', () => {
  it('moves by whole units and keeps the duration', () => {
    expect(keyboardSpan('move', span(d(417, 3, 14), d(418, 1, 2, 3)), -1, 'month')).toEqual(
      span(d(417, 2, 14, 0), d(417, 12, 5, 3)),
    )
  })

  it('moves the end to the next unit and fills its finer slots', () => {
    // Through 9 March stops on the 10th; a month step takes the edge to 1 April, so the end is 31 March.
    expect(keyboardSpan('end', span(d(417, 3), d(419, 3, 9)), 1, 'month')).toEqual(span(d(417, 3, 1, 0), d(419, 3, 31, 0)))
    expect(keyboardSpan('end', span(d(417, 3), d(418, 1)), -1, 'month')).toEqual(span(d(417, 3, 1, 0), d(417, 12, 1, 0)))
  })

  it('skips the days a month does not have when it steps through day units', () => {
    expect(keyboardSpan('move', span(d(417, 2, 28)), 1, 'day')).toEqual(span(d(417, 3, 1, 0)))
    expect(keyboardSpan('move', span(d(416, 2, 28)), 1, 'day')).toEqual(span(d(416, 2, 29, 0)))
    expect(keyboardSpan('move', span(d(417, 3, 1)), -1, 'day')).toEqual(span(d(417, 2, 28, 0)))
  })

  it('skips the hours of a day that does not exist, so a step never goes backwards', () => {
    expect(keyboardSpan('move', span(d(417, 2, 28, 23)), 1, 'hour')).toEqual(span(d(417, 3, 1, 0)))
    expect(keyboardSpan('end', span(d(417, 3, 1), d(417, 3, 1, 0)), 1, 'hour')).toEqual(span(d(417, 3, 1, 0), d(417, 3, 1, 1)))
  })

  it('leaves a point alone when its end is asked to move', () => {
    expect(keyboardSpan('end', span(d(417)), 1, 'year')).toEqual(span(d(417, 1, 1, 0)))
  })
})

describe('keptPrecision and draftForSpan', () => {
  it('keeps the current precision while the start still has its fields', () => {
    expect(keptPrecision('day', d(418, 2, 1), 'month')).toBe('day')
  })

  it('falls back to the scale precision when the start no longer has the field', () => {
    expect(keptPrecision('day', d(418, 2), 'month')).toBe('month')
  })

  it('saves the precision it is given and keeps the title', () => {
    const draft = draftForSpan(stored({}).event, span(d(418, 2, 1, 0), d(418, 2, 9, 0)), 'l2', 'month')
    expect(draft.title).toBe('長期戰')
    expect(draft.start).toEqual(d(418, 2, 1, 0))
    expect(draft.end).toEqual(d(418, 2, 9, 0))
    expect(draft.laneId).toBe('l2')
    expect(draft.precision).toBe('month')
  })

  it('clears the end for a point and keeps the draft valid to save', () => {
    const draft = draftForSpan(stored({ precision: 'year' }).event, span(d(418, 1, 1, 0)), 'l1', 'year')
    expect(draft.end.year).toBeNull()
    expect(toInput(draft, 'gregorian').end).toBeNull()
    expect(draftIssue(draft)).toBeNull()
  })

  it('reports an end before the start through the shared validation', () => {
    expect(draftIssue(draftForSpan(stored({}).event, span(d(418, 5), d(418, 2)), 'l1', 'month'))?.field).toBe('end')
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
    expect(dragResult(click, ax)).toMatchObject({ span: origin, laneId: 'l1', changed: false, datesChanged: false })
  })

  it('moves the event to the own lane under the pointer and fills the finer slots', () => {
    const moved = trackDrag(beginDrag('e1', 'move', origin, 'l1', { x: 0, y: 0 }), { x: 130, y: 60 }, { laneId: 'l2', own: true })
    expect(moved.laneId).toBe('l2')
    expect(dragResult(moved, ax)).toMatchObject({ span: span(d(417, 4, 1, 0), d(418, 2, 1, 0)), laneId: 'l2', changed: true, datesChanged: true })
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
    expect(dragResult(resize, ax)).toMatchObject({ span: span(d(417, 3, 1, 0), d(418, 4, 1, 0)), laneId: 'l1', changed: true, datesChanged: true })
  })

  it('reports nothing changed when the snapped result covers the origin units', () => {
    const resize = trackDrag(beginDrag('e1', 'start', origin, 'l1', { x: 0, y: 0 }), { x: 6, y: 0 }, null)
    expect(dragResult(resize, ax).changed).toBe(false)
  })

  it('does not write a sub-unit move of an incomplete date, even though it fills the slots', () => {
    const origin = span(d(417, 3, 14))
    const nudged = trackDrag(beginDrag('e1', 'move', origin, 'l1', { x: 0, y: 0 }), { x: 30, y: 60 }, { laneId: 'l1', own: true })
    expect(dragResult(nudged, ax).changed).toBe(false)
  })

  it('keeps the origin span as stored on a lane-only change', () => {
    const laneOnly = trackDrag(beginDrag('e1', 'move', span(d(417, 3, 14, 9)), 'l1', { x: 0, y: 0 }), { x: 10, y: 60 }, { laneId: 'l2', own: true })
    expect(dragResult(laneOnly, ax)).toMatchObject({ span: span(d(417, 3, 14, 9)), laneId: 'l2', changed: true, datesChanged: false })
  })

  it('saves the finer of the event and view precision for moved dates, and the event precision for a lane-only change', () => {
    const moved = (precision: Precision | null) => dragResult({ ...beginDrag('e1', 'move', origin, 'l1', { x: 0, y: 0 }, precision), moved: true, x: 130 }, ax)
    expect(moved('year').precision).toBe('month')
    // An hour event stays an hour event at month scale, so it keeps its length.
    expect(moved('hour').precision).toBe('hour')
    const laneOnly = (precision: Precision | null) => dragResult({ ...beginDrag('e1', 'move', span(d(417, 3, 14, 9)), 'l1', { x: 0, y: 0 }, precision), moved: true, laneId: 'l2' }, ax)
    expect(laneOnly('hour').precision).toBe('hour')
    expect(laneOnly(null).precision).toBe('month')
  })

  it('cancels with the origin and no change, even after movement', () => {
    const moved = trackDrag(beginDrag('e1', 'move', origin, 'l1', { x: 0, y: 0 }), { x: 360, y: 60 }, { laneId: 'l2', own: true })
    const cancelled = cancelDrag(moved)
    expect(dragResult(cancelled, ax)).toMatchObject({ span: origin, laneId: 'l1', changed: false, datesChanged: false })
    expect(trackDrag(cancelled, { x: 0, y: 0 }, null)).toBe(cancelled)
  })

  it('starts without the keep-finer modifier and records it when it is held', () => {
    const start = beginDrag('e1', 'move', origin, 'l1', { x: 0, y: 0 })
    expect(start.keepFine).toBe(false)
    expect(withKeepFine(start, true).keepFine).toBe(true)
    expect(withKeepFine(withKeepFine(start, true), false).keepFine).toBe(false)
  })

  it('keeps the finer units while the modifier is held and drops them when it is released', () => {
    const from = span(d(417, 3, 17, 9))
    let state = beginDrag('e1', 'move', from, 'l1', { x: 0, y: 0 })
    state = trackDrag(withKeepFine(state, true), { x: 130, y: 0 }, null)
    expect(dragResult(state, ax).span).toEqual(span(d(417, 4, 17, 9)))
    state = withKeepFine(state, false)
    expect(dragResult(state, ax).span).toEqual(span(d(417, 4, 1, 0)))
  })

  it('takes no modifier once the drag is cancelled', () => {
    const cancelled = cancelDrag(beginDrag('e1', 'move', origin, 'l1', { x: 0, y: 0 }))
    expect(withKeepFine(cancelled, true)).toBe(cancelled)
  })
})

describe('moves keep the duration', () => {
  it('shifts the start, then ends the span one original duration later', () => {
    const origin = span(d(417, 3, 17, 9), d(418, 1, 5, 6))
    expect(candidateSpan('move', origin, 119, axis('month'))).toEqual(span(d(417, 4, 1, 0), d(418, 1, 19, 21)))
  })

  it('clamps a held Feb 29-31 start and keeps the 39-hour span from it', () => {
    const origin = span(d(417, 1, 29, 10), d(417, 1, 31, 1))
    expect(candidateSpan('move', origin, 120, axis('month'), true)).toEqual(span(d(417, 2, 28, 10), d(417, 3, 2, 1)))
  })

  it('counts Feb 29 in a leap year', () => {
    const origin = span(d(416, 1, 31, 10), d(416, 2, 2, 0))
    expect(candidateSpan('move', origin, 120, axis('month'), true)).toEqual(span(d(416, 2, 29, 10), d(416, 3, 2, 0)))
  })

  it('keeps a day-precision span whole when its start is clamped', () => {
    expect(candidateSpan('move', span(d(417, 1, 29), d(417, 1, 31)), 120, axis('month'), true)).toEqual(
      span(d(417, 2, 28, 0), d(417, 3, 2, 0)),
    )
  })

  it('moves backwards by the same rule', () => {
    expect(candidateSpan('move', span(d(417, 3, 1, 0), d(417, 3, 3, 0)), -120, axis('month'), true)).toEqual(
      span(d(417, 2, 1, 0), d(417, 2, 3, 0)),
    )
  })

  it('applies the same rule to Alt+arrow moves', () => {
    expect(keyboardSpan('move', span(d(417, 1, 29, 10), d(417, 1, 31, 1)), 1, 'month')).toEqual(span(d(417, 2, 28, 10), d(417, 3, 2, 1)))
  })

  it('stops a move at MAX_YEAR and at the minimum year, so the end never passes them', () => {
    expect(candidateSpan('move', span(d(99_990), d(99_995)), 1200, axis('year'))).toEqual(span(d(99_994, 1, 1, 0), d(99_999, 1, 1, 0)))
    expect(candidateSpan('move', span(d(-99_990), d(-99_985)), -1200, axis('year'))).toEqual(
      span(d(-99_999, 1, 1, 0), d(-99_994, 1, 1, 0)),
    )
  })

  it('stops a border at MAX_YEAR and keeps the other edge', () => {
    expect(candidateSpan('end', span(d(417), d(99_998)), 1200, axis('year'))).toEqual(span(d(417, 1, 1, 0), d(99_999, 1, 1, 0)))
  })
})

describe('point borders', () => {
  it('turn a point into a range from the point to the pointer unit, in either direction', () => {
    const point = span(d(417, 3))
    // Two months of travel make a two-month range, March and April.
    expect(candidateSpan('end', point, 240, axis('month'))).toEqual(span(d(417, 3, 1, 0), d(417, 4, 1, 0)))
    expect(candidateSpan('start', point, 240, axis('month'))).toEqual(span(d(417, 3, 1, 0), d(417, 4, 1, 0)))
    expect(candidateSpan('start', point, -120, axis('month'))).toEqual(span(d(417, 2, 1, 0), d(417, 2, 1, 0)))
  })

  it('stays a point below one unit of travel', () => {
    expect(candidateSpan('end', span(d(417, 3)), 59, axis('month'))).toEqual(span(d(417, 3, 1, 0)))
  })
})

describe('scheduleDate', () => {
  it('returns a complete date at the view precision, as a drop does', () => {
    const date = scheduleDate(417.2, 'month')
    expect(date).toEqual(d(417, 3, 1, 0))
    expect(precisionFits('month', date)).toBe(true)
  })
})

describe('clampToViewport', () => {
  it('keeps the pointer inside the visible window', () => {
    expect(clampToViewport(-30, 0, 800)).toBe(0)
    expect(clampToViewport(900, 0, 800)).toBe(800)
    expect(clampToViewport(300, 0, 800)).toBe(300)
  })
})

describe('keyed gate', () => {
  it('lets one write per key run and reports a busy key as null until it settles', async () => {
    const gate = createKeyedGate()
    let release!: () => void
    const first = gate.run('e1', () => new Promise<string>((resolve) => (release = () => resolve('first'))))
    expect(gate.busy('e1')).toBe(true)
    expect(await gate.run('e1', async () => 'second')).toBeNull()
    expect(await gate.run('e2', async () => 'other')).toBe('other')
    release()
    expect(await first).toBe('first')
    expect(gate.busy('e1')).toBe(false)
    expect(await gate.run('e1', async () => 'third')).toBe('third')
  })
})

describe('Feb 29-31 drop zones', () => {
  it('describe the clamped day that is saved, not the pointer day', () => {
    expect(describeSpan(span(dateAtUnit(unitOfDate(d(417, 2, 29), 'day'), 'day')), 'day')).toEqual(['Y417-02-28', 'Y417-02-28'])
    expect(describeSpan(span(dateAtUnit(unitOfDate(d(416, 2, 29), 'day'), 'day')), 'day')).toEqual(['Y416-02-29', 'Y416-02-29'])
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

describe('planDragSave', () => {
  const input = (overrides: Partial<ReturnType<typeof toInput>>) => ({ ...toInput(draftForSpan(stored({}).event, span(d(418, 2)), 'l1', 'month'), 'gregorian'), ...overrides })

  it('updates an own event in place', () => {
    const plan = planDragSave(stored({}), input({}))
    expect(plan).toEqual({ kind: 'update', id: 'e1', input: input({}) })
  })

  it('sets the three date fields together when an inherited event moves', () => {
    const plan = planDragSave(stored({ laneId: 'l1' }, 'group'), input({ laneId: 'l1' }))
    const dates = input({})
    expect(plan).toEqual({
      kind: 'override',
      groupEventId: 'e1',
      set: { start: dates.start, end: dates.end, precision: dates.precision },
      clear: [],
    })
  })

  it('sets only the lane when an inherited event changes lane alone', () => {
    const base = stored({}, 'group')
    const sameDates = { ...toInput(draftForSpan(base.event, span(d(417, 3, 14)), 'l1', 'day'), 'gregorian'), laneId: 'l9' }
    expect(planDragSave(base, sameDates)).toEqual({ kind: 'override', groupEventId: 'e1', set: { laneId: 'l9' }, clear: [] })
  })

  it('sets the dates and the lane in one plan when both change', () => {
    const plan = planDragSave(stored({ laneId: 'l1' }, 'group'), input({ laneId: 'l9' }))
    expect(plan).toMatchObject({ kind: 'override', clear: [], set: { laneId: 'l9', start: input({}).start, end: input({}).end } })
    expect(Object.keys(plan.kind === 'override' ? plan.set : {}).sort()).toEqual(['end', 'laneId', 'precision', 'start'])
  })

  it('sets nothing when an inherited event is dropped where it was', () => {
    const base = stored({}, 'group')
    expect(planDragSave(base, toInput(draftForSpan(base.event, span(d(417, 3, 14)), 'l1', 'day'), 'gregorian'))).toEqual({
      kind: 'override',
      groupEventId: 'e1',
      set: {},
      clear: [],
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
    // March through January includes January.
    expect(describeSpan(span(d(417, 3), d(418, 1)), 'month')).toEqual([
      'Y417-03 → Y418-01 · 11 個月',
      'Y417-03 → Y418-01 · 11 months',
    ])
  })

  it('shows complete dates down to the scale precision', () => {
    expect(describeSpan(span(d(417, 3, 14, 0), d(418, 1, 1, 0)), 'month')[0]).toBe('Y417-03 → Y418-01 · 10 個月')
  })

  it('uses the scale word and the singular for one unit', () => {
    expect(describeSpan(span(d(417), d(419)), 'year')[0]).toBe('Y417 → Y419 · 3 年')
    expect(describeSpan(span(d(417), d(417)), 'year')[1]).toBe('Y417 → Y417 · 1 year')
  })

  it('describes days and hours, and shows only the fields the scale resolves', () => {
    expect(describeSpan(span(d(417, 3, 14, 9), d(417, 3, 16, 9)), 'day')).toEqual([
      'Y417-03-14 → Y417-03-16 · 2 日',
      'Y417-03-14 → Y417-03-16 · 2 days',
    ])
    expect(describeSpan(span(d(417, 3, 14, 9), d(417, 3, 14, 12)), 'hour')).toEqual([
      'Y417-03-14 09:00 → Y417-03-14 12:00 · 3 小時',
      'Y417-03-14 09:00 → Y417-03-14 12:00 · 3 hours',
    ])
    expect(describeSpan(span(d(417, 3, 14, 9)), 'month')).toEqual(['Y417-03', 'Y417-03'])
  })

  it('describes a point by its date alone', () => {
    expect(describeSpan(span(d(417, 3)), 'month')).toEqual(['Y417-03', 'Y417-03'])
  })
})

/** The backend's check for one write: the plan's fields apply together, then the event is validated once. */
function applyPlan(stored: EffectiveEvent, plan: SavePlan): { valid: boolean; start: EventDate | null; end: EventDate | null } {
  if (plan.kind === 'update') return { valid: true, start: plan.input.start, end: plan.input.end }
  const start = plan.set.start !== undefined ? (plan.set.start as EventDate | null) : stored.event.start
  const end = plan.set.end !== undefined ? (plan.set.end as EventDate | null) : stored.event.end
  return { valid: !(start && end && compareDates(end, start) < 0), start, end }
}

/** A drag of `kind` on `item` by `dx` pixels, planned as the view would save it. Null when the drop writes nothing. */
function dropPlan(item: EffectiveEvent, scale: Scale, kind: DragKind, dx: number, keepFine: boolean) {
  const axis: DragAxis = { from: 415, pxPerYear: pxPerYear(scale), scale }
  const origin = { start: item.event.start!, end: item.event.end }
  const state = withKeepFine(trackDrag(beginDrag(item.event.id, kind, origin, item.event.laneId, { x: 0, y: 0 }, item.event.precision), { x: dx, y: 0 }, null), keepFine)
  const result = dragResult(state, axis)
  if (!result.changed) return null
  const draft = draftForSpan(item.event, result.span, result.laneId, result.precision)
  return { result, issue: rangeIssue(result.span) ?? draftIssue(draft), plan: planDragSave(item, toInput(draft, 'gregorian')) }
}

const DRAG_SCALES: Scale[] = ['hour', 'day', 'month', 'year']

describe('planDragSave is one write', () => {
  it('moves an inherited range past its stored end in one valid set', () => {
    const item = stored({ start: d(415), end: d(416), precision: 'year' }, 'group')
    const drop = dropPlan(item, 'year', 'move', 3 * pxPerYear('year'), false)!
    expect(drop.issue).toBeNull()
    expect(drop.plan).toMatchObject({
      kind: 'override',
      clear: [],
      set: { start: drop.result.span.start, end: drop.result.span.end, precision: 'year' },
    })
    expect(applyPlan(item, drop.plan)).toEqual({ valid: true, start: drop.result.span.start, end: drop.result.span.end })
  })

  it('moves an inherited range earlier in one valid set', () => {
    const item = stored({ start: d(415), end: d(420), precision: 'year' }, 'group')
    const drop = dropPlan(item, 'year', 'move', -2 * pxPerYear('year'), false)!
    expect(drop.plan).toMatchObject({ kind: 'override', clear: [], set: { start: drop.result.span.start, end: drop.result.span.end, precision: 'year' } })
    expect(applyPlan(item, drop.plan).valid).toBe(true)
  })

  it('keeps every write valid for a dragged point past the scale units it moves across', () => {
    for (const scale of DRAG_SCALES) {
      const item = stored({ start: d(415, 6, 20, 0), end: null, precision: 'day' }, 'group')
      for (const units of [-3, -1, 1, 3, 9]) {
        const drop = dropPlan(item, scale, 'move', units * unitWidth(scale), false)
        if (drop) expect(applyPlan(item, drop.plan).valid, `${scale} ${units}`).toBe(true)
      }
    }
  })
})

describe('randomized drags', () => {
  it('never sends a write that leaves an event with its end before its start', () => {
    const next = prng(415)
    let written = 0
    for (let i = 0; i < 6000; i++) {
      const scale = pick(next, DRAG_SCALES)
      const item = randomEvent(next)
      const kind: DragKind = item.event.end === null ? 'move' : pick(next, ['move', 'start', 'end'] as const)
      const dx = (between(next, -40, 40) + (next() - 0.5) * 0.8) * (unitWidth(scale))
      const drop = dropPlan(item, scale, kind, dx, next() < 0.5)
      if (!drop) continue
      if (drop.issue) {
        expect(drop.issue, JSON.stringify(drop.result.span)).toMatchObject({ en: 'End is before start' })
        continue
      }
      written++
      if (item.source !== 'own') expect(drop.plan).toMatchObject({ kind: 'override', clear: [] })
      const applied = applyPlan(item, drop.plan)
      expect(applied.valid, JSON.stringify({ item: item.event, kind, scale, span: drop.result.span })).toBe(true)
      expect(applied.end).toEqual(drop.result.span.end)
      expect(applied.start).toEqual(drop.result.span.start)
    }
    expect(written).toBeGreaterThan(1000)
  })
})

/** Seeded PRNG (mulberry32), so a failing random case reproduces. */
function prng(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function pick<T>(next: () => number, items: readonly T[]): T {
  return items[Math.floor(next() * items.length)]
}

function between(next: () => number, min: number, max: number): number {
  return min + Math.floor(next() * (max - min + 1))
}

/** A date with its fields nested: a day needs a month, an hour needs a day. Days stop at 28 so every month holds them. */
function randomDate(next: () => number): EventDate {
  const month = next() < 0.4 ? null : between(next, 1, 12)
  const day = month === null || next() < 0.4 ? null : between(next, 1, 28)
  const hour = day === null || next() < 0.4 ? null : between(next, 0, 23)
  return { year: between(next, -20, 60), month, day, hour }
}

/** A stored inherited or own event with a valid range. The end is null on about one event in five. */
function randomEvent(next: () => number): EffectiveEvent {
  const start = randomDate(next)
  let end: EventDate | null = null
  if (next() >= 0.2) {
    const other = randomDate(next)
    end = compareDates(other, start) >= 0 ? other : { ...start }
  }
  const precision = pick(next, (['year', 'month', 'day', 'hour'] as Precision[]).filter((p) => precisionFits(p, start)))
  return stored({ id: 'e1', start, end, precision, laneId: 'l1' }, next() < 0.5 ? 'group' : 'own')
}

describe('draft span', () => {
  const draft = (end: boolean) => ({
    ...emptyDraft('l1'),
    title: 'Draft',
    start: { year: 5, month: null, day: null, hour: null },
    end: end ? { year: 8, month: null, day: null, hour: null } : { year: null, month: null, day: null, hour: null },
  })

  it('reads nothing from an unscheduled draft', () => {
    expect(draftSpan(emptyDraft('l1'))).toBeNull()
  })

  it('reads a point and a range from the draft dates', () => {
    expect(draftSpan(draft(false))).toEqual({ start: { year: 5, month: null, day: null, hour: null }, end: null })
    expect(draftSpan(draft(true))!.end).toEqual({ year: 8, month: null, day: null, hour: null })
  })
})

describe('clampDraftSpan', () => {
  const at = (year: number): EventDate => ({ year, month: null, day: null, hour: null })

  it('keeps an ordered range and a point', () => {
    expect(clampDraftSpan({ start: at(5), end: at(8) })).toEqual({ start: at(5), end: at(8) })
    expect(clampDraftSpan({ start: at(5), end: null })).toEqual({ start: at(5), end: null })
  })

  it('moves an end that falls before the start to the start', () => {
    expect(clampDraftSpan({ start: at(5), end: at(2) })).toEqual({ start: at(5), end: at(5) })
  })
})

describe('draftDragResult', () => {
  const axis: DragAxis = { from: 0, pxPerYear: 100, scale: 'year' }
  const range = { start: { year: 5, month: null, day: null, hour: null }, end: { year: 8, month: null, day: null, hour: null } }
  const state = (kind: DragKind, dx: number, keepFine = false, origin: Span = range) => ({
    ...beginDrag('__draft__', kind, origin, 'l1', { x: 0, y: 0 }),
    x: dx,
    moved: true,
    keepFine,
  })

  it('moves a draft by a unit one finer than the view, keeping its length', () => {
    const result = draftDragResult(state('move', 25), axis)
    expect(result.span.start.month).toBe(4)
    expect(result.datesChanged).toBe(true)
  })

  it('snaps to the view unit while the keep-scale modifier is held', () => {
    const result = draftDragResult(state('move', 100, true), axis)
    expect(result.span.start.year).toBe(6)
  })

  it('reports no change when the drag lands on the same unit', () => {
    expect(draftDragResult(state('move', 0), axis).datesChanged).toBe(false)
  })

  it('moves the end to the start when the start is dragged past it', () => {
    const { span } = draftDragResult(state('start', 500), axis)
    expect(span.start.year).toBe(10)
    expect(span.end).toEqual(span.start)
  })

  it('clamps an end dragged before the start to the start', () => {
    const { span } = draftDragResult(state('end', -500), axis)
    expect(span.end).toEqual(span.start)
  })

  it('keeps the span of a cancelled or unmoved drag', () => {
    const cancelled = { ...state('move', 100), cancelled: true }
    expect(draftDragResult(cancelled, axis).span).toEqual(range)
    expect(draftDragResult({ ...state('move', 100), moved: false }, axis).datesChanged).toBe(false)
  })
})

describe('ends include their last unit', () => {
  it('moves a month range by a month and keeps all of its months', () => {
    // January through March, moved a month, is February through April.
    expect(candidateSpan('move', span(d(417, 1), d(417, 3)), 120, axis('month'), false, GREGORIAN, 'month')).toEqual(
      span(d(417, 2, 1, 0), d(417, 4, 1, 0)),
    )
  })

  it('moves a year range at year scale and keeps all of its years, across a leap year', () => {
    expect(candidateSpan('move', span(d(1), d(3)), 120, axis('year'), false, GREGORIAN, 'year')).toEqual(span(d(2, 1, 1, 0), d(4, 1, 1, 0)))
  })

  it('keeps an hour event an hour event, and its length, when moved at year scale', () => {
    const moved = candidateSpan('move', span(d(417, 3, 2, 14), d(417, 3, 2, 15)), 120, axis('year'), false, GREGORIAN, 'hour')
    expect(moved).toEqual(span(d(418, 1, 1, 0), d(418, 1, 1, 1)))
  })

  it('leaves the end where it stops when the start of a month range is dragged at day scale', () => {
    // Stored in days from then on: January through March ends on 31 March.
    const dragged = candidateSpan('start', span(d(417, 1), d(417, 3)), 10 * unitWidth('day'), axis('day'), false, GREGORIAN, 'month')
    expect(dragged.end).toEqual(d(417, 3, 31, 0))
    expect(dragged.start).toEqual(d(417, 1, 11, 0))
  })

  it('reads a filled day end as the whole day, as a typed one', () => {
    const typed = keyboardSpan('move', span(d(417, 10, 2), d(417, 10, 4)), 1, 'day', GREGORIAN, 'day')
    const filled = keyboardSpan('move', span(d(417, 10, 2, 0), d(417, 10, 4, 0)), 1, 'day', GREGORIAN, 'day')
    expect(typed).toEqual(span(d(417, 10, 3, 0), d(417, 10, 5, 0)))
    expect(filled).toEqual(typed)
  })
})
