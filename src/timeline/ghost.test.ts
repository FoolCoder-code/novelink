import { describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { EffectiveEvent, EventDate, Lane } from '@/api/timeline'
import { ordinal } from './date'
import { emptyDraft, type DateDraft, type EventDraft } from './draft'
import { ghostSpan } from './ghost'
import { DEFAULT_ROW_PITCH, HAIR_PX, RANGE_BLOCK_PX, rowInset } from './layout'

/** Rows start half a row gap down the lane. */
const INSET = rowInset(DEFAULT_ROW_PITCH)
import { GREGORIAN } from './rulesetMath'
import { pxPerYear, type Scale } from './scale'

setActivePinia(createPinia())

const LANES: Lane[] = [
  { rulesetId: 'gregorian', id: 'l1', name: '主線', sort: 0, shape: 'circle', color: null, origin: 'own' },
  { rulesetId: 'gregorian', id: 'l2', name: '林默', sort: 1, shape: 'circle', color: null, origin: 'own' },
]
const YEAR_PX = pxPerYear('year')
const START: EventDate = { year: 417, month: 3, day: 14, hour: null }

const at = (year: number | null, month: number | null = null, day: number | null = null, hour: number | null = null): DateDraft => ({
  year,
  month,
  day,
  hour,
})

function draftWith(patch: Partial<EventDraft> = {}): EventDraft {
  return { ...emptyDraft('l1'), title: '倉庫之夜', start: at(417, 3, 14), ...patch }
}

function span(draft: EventDraft, scale: Scale = 'year', zoom = 1, windowStart = 400, viewYears = 100, others: EffectiveEvent[] = []) {
  return ghostSpan(draft, LANES, scale, zoom, windowStart, viewYears, others)
}

function saved(id: string, laneId: string | null, start: EventDate): EffectiveEvent {
  const event = { id, title: id, laneId, rulesetId: null, start, end: null, precision: 'day' as const, locationEntryId: null, sceneId: null, description: null, image: null, participants: [], createdAt: 0, updatedAt: 0 }
  return { event, source: 'own', overriddenFields: [] }
}

describe('ghostSpan presence', () => {
  it('draws a point for a scheduled draft without an end', () => {
    expect(span(draftWith())).toMatchObject({ laneId: 'l1', kind: 'point', outside: null })
  })

  it('draws a range when the draft has a valid end', () => {
    expect(span(draftWith({ end: at(420) }))).toMatchObject({ kind: 'range' })
  })

  it('draws nothing for an unscheduled draft', () => {
    expect(span(draftWith({ start: at(null) }))).toBeNull()
  })

  it('draws nothing when the end is before the start', () => {
    expect(span(draftWith({ start: at(420), end: at(417) }))).toBeNull()
  })

  it('draws nothing when an end is set but the start is unscheduled', () => {
    expect(span(draftWith({ start: at(null), end: at(420) }))).toBeNull()
  })

  it('draws nothing for an out-of-range month, day or hour', () => {
    expect(span(draftWith({ start: at(417, 13, null) }))).toBeNull()
    expect(span(draftWith({ start: at(417, 3, 32) }))).toBeNull()
    expect(span(draftWith({ start: at(417, 3, 14, 24) }))).toBeNull()
  })

  it('draws nothing for a field filled out of order', () => {
    expect(span(draftWith({ start: at(417, null, 14) }))).toBeNull()
    expect(span(draftWith({ start: at(417, 3, null, 9) }))).toBeNull()
  })

  it('draws nothing when the precision is finer than the date fields', () => {
    expect(span(draftWith({ start: at(417, 3), precision: 'day' }))).toBeNull()
  })

  it('draws on the unassigned rail when there are no lanes', () => {
    expect(ghostSpan(draftWith({ laneId: null }), [], 'year', 1, 400, 100)!.laneId).toBeNull()
  })

  it('still draws with an empty title, since only the dates are checked', () => {
    expect(span(draftWith({ title: '   ' }))).not.toBeNull()
  })
})

describe('ghostSpan geometry', () => {
  it('centres a point marker on its time, measured from the window edge', () => {
    const result = span(draftWith(), 'year', 1, 415)
    expect(result!.width).toBe(10)
    expect(result!.left + 5).toBeCloseTo((ordinal(START) - 415) * YEAR_PX, 6)
  })

  it('draws a range from its start through its last year at the zoomed scale', () => {
    // Through Y420 stops where Y421 starts.
    const end: EventDate = { year: 421, month: null, day: null, hour: null }
    const result = span(draftWith({ end: at(420) }), 'year', 2, 410)
    expect(result!.width).toBeCloseTo((ordinal(end) - ordinal(START)) * YEAR_PX * 2, 6)
    expect(result!.left).toBeCloseTo((ordinal(START) - 410) * YEAR_PX * 2, 6)
  })

  it('draws a range shorter than a marker at its true width', () => {
    const end: EventDate = { year: 417, month: 3, day: 15, hour: null }
    expect(span(draftWith({ end: at(417, 3, 15) }), 'year')!.width).toBeCloseTo(Math.max(HAIR_PX, (ordinal(end) - ordinal(START)) * YEAR_PX), 6)
  })

  it('draws the same range wider on a month scale', () => {
    const yearWidth = span(draftWith({ end: at(418) }), 'year')!.width
    const monthWidth = span(draftWith({ end: at(418) }), 'month')!.width
    expect(monthWidth).toBeCloseTo(yearWidth * 12, 6)
  })

  it('scales the width with zoom', () => {
    const base = span(draftWith({ end: at(419) }), 'year', 1)!.width
    expect(span(draftWith({ end: at(419) }), 'year', 1.5)!.width).toBeCloseTo(base * 1.5, 6)
  })
})

describe('ghostSpan name', () => {
  it('puts the name of a draft too short for it in a tag, and reaches to the end of the tag', () => {
    const result = span(draftWith({ end: at(417, 3, 20) }))!
    expect(result.inside).toBe(false)
    expect(result.extent).toBeGreaterThan(result.width + 40)
  })

  it('keeps the name inside a draft long enough for it', () => {
    expect(span(draftWith({ end: at(440) }))!.inside).toBe(true)
  })
})

describe('ghostSpan live updates', () => {
  it('moves when the start year changes', () => {
    const before = span(draftWith(), 'year', 1, 400)!
    const after = span(draftWith({ start: at(418, 3, 14) }), 'year', 1, 400)!
    expect(after.left - before.left).toBeCloseTo(YEAR_PX, 6)
  })

  it('stretches when the end year changes', () => {
    const short = span(draftWith({ end: at(418) }))!
    const long = span(draftWith({ end: at(421) }))!
    expect(long.width - short.width).toBeCloseTo(3 * YEAR_PX, 6)
  })

  it('becomes a range when an end is typed, and a point when it is cleared', () => {
    expect(span(draftWith({ end: at(420) }))!.kind).toBe('range')
    expect(span(draftWith({ end: at(null) }))!.kind).toBe('point')
  })

  it('disappears when a field becomes invalid, and returns when it is fixed', () => {
    expect(span(draftWith({ start: at(417, 3, 40) }))).toBeNull()
    expect(span(draftWith({ start: at(417, 3, 14) }))).not.toBeNull()
  })

  it('follows the lane the form selects', () => {
    expect(span(draftWith({ laneId: 'l2' }))!.laneId).toBe('l2')
  })

  it('draws on the unassigned rail when no lane is set or the lane is unknown', () => {
    expect(span(draftWith({ laneId: null }))!.laneId).toBeNull()
    expect(span(draftWith({ laneId: 'gone' }))!.laneId).toBeNull()
  })

  it('follows the precision the form sets, and rejects one finer than the fields', () => {
    expect(span(draftWith({ precision: 'day' }))).not.toBeNull()
    expect(span(draftWith({ precision: 'hour' }))).toBeNull()
  })
})

describe('ghostSpan outside the window', () => {
  it('reports left when the whole ghost lies before the window', () => {
    expect(span(draftWith({ end: at(418) }), 'year', 1, 420, 10)!.outside).toBe('left')
  })

  it('reports right when the whole ghost lies after the window', () => {
    expect(span(draftWith(), 'year', 1, 300, 10)!.outside).toBe('right')
  })

  it('reports no edge when any part of the ghost is still in view', () => {
    expect(span(draftWith({ end: at(420) }), 'year', 1, 418, 10)!.outside).toBeNull()
  })

  it('reports left when a range ends exactly at the window edge', () => {
    // Through Y415 stops at Y416, the window's left edge.
    expect(span(draftWith({ start: at(410), end: at(415) }), 'year', 1, 416, 10)!.outside).toBe('left')
  })

  it('reports no edge before the viewport has a width', () => {
    expect(span(draftWith(), 'year', 1, 300, 0)!.outside).toBeNull()
  })

  it('leaves the placement alone, so the window never has to move to show it', () => {
    expect(span(draftWith(), 'year', 1, 300, 10)!.left).toBeGreaterThan(10 * YEAR_PX)
  })

  it('uses the same window rules on a month scale', () => {
    expect(span(draftWith(), 'month', 1, 300, 10)!.outside).toBe('right')
    expect(span(draftWith(), 'month', 1, 417, 0.5)!.outside).toBeNull()
  })

  it('does not depend on the window width for placement', () => {
    expect(span(draftWith(), 'year', 1, 400, 1000)!.left).toBe(span(draftWith(), 'year', 1, 400, 1)!.left)
  })
})

describe('ghostSpan row on the unassigned rail', () => {
  const START_EVENT: EventDate = START
  const FAR: EventDate = { year: 100, month: null, day: null, hour: null }

  it('moves a lane draft under a lane event it overlaps', () => {
    expect(span(draftWith({ laneId: 'l1' }), 'year', 1, 400, 100, [saved('a', 'l1', START_EVENT)])!.rowTop).toBe(INSET + DEFAULT_ROW_PITCH)
  })

  it('keeps a lane draft on row 0 over a free range', () => {
    expect(span(draftWith({ laneId: 'l1' }), 'year', 1, 400, 100, [saved('a', 'l1', FAR)])!.rowTop).toBe(INSET)
  })

  it('ignores events of other lanes when packing a lane draft', () => {
    expect(span(draftWith({ laneId: 'l1' }), 'year', 1, 400, 100, [saved('a', 'l2', START_EVENT)])!.rowTop).toBe(INSET)
  })

  it('grows the lane height when the draft needs a new row', () => {
    const height = span(draftWith({ laneId: 'l1' }), 'year', 1, 400, 100, [saved('a', 'l1', START_EVENT)])!.height
    expect(height).toBe(2 * DEFAULT_ROW_PITCH)
  })

  it('does not collide with the event it edits once that event is left out', () => {
    expect(span(draftWith({ laneId: 'l1' }), 'year', 1, 400, 100, [])!.rowTop).toBe(INSET)
  })

  it('ignores lane events when packing an unassigned draft', () => {
    expect(span(draftWith({ laneId: null }), 'year', 1, 400, 100, [saved('a', 'l1', START_EVENT)])!.rowTop).toBe(INSET)
  })

  it('takes row 0 when no unassigned event is in its way', () => {
    expect(span(draftWith({ laneId: null }), 'year', 1, 400, 100, [saved('a', null, FAR)])!.rowTop).toBe(INSET)
  })

  it('sits under an unassigned event it clashes with at the same time', () => {
    expect(span(draftWith({ laneId: null }), 'year', 1, 400, 100, [saved('a', null, START_EVENT)])!.rowTop).toBe(INSET + DEFAULT_ROW_PITCH)
  })

  it('takes the first row free at its own time', () => {
    const others = [saved('a', null, START_EVENT), saved('b', null, START_EVENT), saved('c', null, FAR)]
    expect(span(draftWith({ laneId: null }), 'year', 1, 400, 100, others)!.rowTop).toBe(INSET + 2 * DEFAULT_ROW_PITCH)
  })
})

describe('ghostSpan packs against every overlap shape', () => {
  const savedRange = (id: string, start: EventDate, end: EventDate): EffectiveEvent => {
    const event = saved(id, 'l1', start).event
    return { event: { ...event, end }, source: 'own', overriddenFields: [] }
  }
  const draftAt = (start: DateDraft, end: DateDraft | null = null) => draftWith({ laneId: 'l1', start, end: end ?? at(null) })
  const rowOf = (ghost: ReturnType<typeof span>) => (ghost!.rowTop - INSET) / DEFAULT_ROW_PITCH

  it('moves a ranged ghost that contains a point event onto a new row', () => {
    const event = saved('p', 'l1', { year: 418, month: null, day: null, hour: null })
    expect(rowOf(span(draftAt(at(417, 3, 14), at(420)), 'year', 1, 400, 100, [event]))).toBe(1)
  })

  it('moves a point ghost that sits inside a ranged event onto a new row', () => {
    const event = savedRange('r', { year: 416, month: null, day: null, hour: null }, { year: 420, month: null, day: null, hour: null })
    expect(rowOf(span(draftAt(at(418)), 'year', 1, 400, 100, [event]))).toBe(1)
  })

  it('moves a ranged ghost that contains a ranged event onto a new row', () => {
    const event = savedRange('r', { year: 418, month: null, day: null, hour: null }, { year: 419, month: null, day: null, hour: null })
    expect(rowOf(span(draftAt(at(417), at(420)), 'year', 1, 400, 100, [event]))).toBe(1)
  })

  it('moves a ranged ghost that partly overlaps an event at its start', () => {
    const event = savedRange('r', { year: 417, month: null, day: null, hour: null }, { year: 420, month: null, day: null, hour: null })
    expect(rowOf(span(draftAt(at(416), at(418)), 'year', 1, 400, 100, [event]))).toBe(1)
  })

  it('moves a ranged ghost that partly overlaps an event at its end', () => {
    const event = savedRange('r', { year: 416, month: null, day: null, hour: null }, { year: 419, month: null, day: null, hour: null })
    expect(rowOf(span(draftAt(at(418), at(421)), 'year', 1, 400, 100, [event]))).toBe(1)
  })

  it('moves a ranged ghost that matches an identical event span', () => {
    const event = savedRange('r', { year: 417, month: null, day: null, hour: null }, { year: 419, month: null, day: null, hour: null })
    expect(rowOf(span(draftAt(at(417), at(419)), 'year', 1, 400, 100, [event]))).toBe(1)
  })

  it('keeps a ghost on row 0 when a range ends the day before an event starts', () => {
    const event = savedRange('r', { year: 417, month: 3, day: 14, hour: null }, { year: 419, month: null, day: null, hour: null })
    expect(rowOf(span(draftAt(at(416), at(417, 3, 13)), 'year', 1, 400, 100, [event]))).toBe(0)
    // Ending on the day the event starts shares that day.
    expect(rowOf(span(draftAt(at(416), at(417, 3, 14)), 'year', 1, 400, 100, [event]))).toBe(1)
  })

  it('moves a point ghost off a range it touches at the end, as a saved point would', () => {
    const event = savedRange('r', { year: 416, month: null, day: null, hour: null }, { year: 417, month: 3, day: 14, hour: null })
    expect(rowOf(span(draftAt(at(417, 3, 14)), 'year', 1, 400, 100, [event]))).toBe(1)
  })

  it('stacks a ghost below every event it contains, at the first row free for it', () => {
    const others = [
      savedRange('a', { year: 416, month: null, day: null, hour: null }, { year: 419, month: null, day: null, hour: null }),
      saved('b', 'l1', { year: 417, month: null, day: null, hour: null }),
    ]
    expect(rowOf(span(draftAt(at(415), at(425)), 'year', 1, 400, 100, others))).toBe(2)
  })
})

describe('ghostSpan at the lane row pitch', () => {
  it('packs the draft at the lane pitch, half a gap from the lane top', () => {
    const range = (id: string): EffectiveEvent => ({ ...saved(id, 'l1', START), event: { ...saved(id, 'l1', START).event, end: { year: 420, month: null, day: null, hour: null } } })
    const others = [range('r0'), range('r1'), range('r2')]
    const pitch = RANGE_BLOCK_PX + 2
    const ghost = ghostSpan(draftWith({ laneId: 'l1' }), LANES, 'year', 1, 400, 100, others, GREGORIAN, pitch)
    expect(ghost).toMatchObject({ rowTop: rowInset(pitch) + 3 * pitch, height: 4 * pitch })
  })
})
