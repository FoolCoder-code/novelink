import { describe, expect, it } from 'vitest'
import type { EffectiveEvent, Event } from '@/api/timeline'
import { draftFromEvent, draftIssue, emptyDraft, isEditable, planSave, toInput, type EventDraft } from './draft'

function draftWith(patch: Partial<EventDraft>): EventDraft {
  return { ...emptyDraft('l1'), title: '倉庫之夜', start: { year: 417, month: 3, day: 14, hour: null }, precision: 'day', ...patch }
}

function eventOf(source: EffectiveEvent['source'], overridden: string[] = []): EffectiveEvent {
  const event: Event = {
    id: 'g1',
    title: '群組標題',
    laneId: 'l1',
    start: { year: 417, month: 3, day: 14, hour: null },
    end: null,
    precision: 'day',
    locationEntryId: null,
    sceneId: null,
    description: null,
    image: null,
    participants: ['p1'],
    createdAt: 0,
    updatedAt: 0,
  }
  return { event, source, overriddenFields: overridden as EffectiveEvent['overriddenFields'] }
}

describe('draftIssue', () => {
  it('accepts a valid scheduled draft', () => {
    expect(draftIssue(draftWith({}))).toBeNull()
  })

  it('accepts an unscheduled draft with a title only', () => {
    expect(draftIssue(draftWith({ start: { year: null, month: null, day: null, hour: null } }))).toBeNull()
  })

  it('requires a non-empty title', () => {
    expect(draftIssue(draftWith({ title: '   ' }))?.field).toBe('title')
  })

  it('refuses month, day or hour without a year', () => {
    expect(draftIssue(draftWith({ start: { year: null, month: 3, day: null, hour: null } }))?.field).toBe('start')
  })

  it('checks month, day and hour ranges and their order', () => {
    expect(draftIssue(draftWith({ start: { year: 417, month: 13, day: null, hour: null } }))?.zh).toBe('月份須介於 1 到 12')
    expect(draftIssue(draftWith({ start: { year: 417, month: 3, day: 32, hour: null } }))?.zh).toBe('日須介於 1 到 31')
    expect(draftIssue(draftWith({ start: { year: 417, month: 3, day: 14, hour: 24 } }))?.zh).toBe('時須介於 0 到 23')
    expect(draftIssue(draftWith({ start: { year: 417, month: null, day: 14, hour: null } }))?.zh).toBe('填日之前須先填月')
    expect(draftIssue(draftWith({ start: { year: 417, month: 3, day: null, hour: 5 } }))?.zh).toBe('填時之前須先填日')
  })

  it('refuses a year that is not a whole number', () => {
    expect(draftIssue(draftWith({ start: { year: 417.5, month: null, day: null, hour: null } }))?.field).toBe('start')
  })

  it('refuses a precision finer than the date fields', () => {
    expect(draftIssue(draftWith({ precision: 'hour' }))?.field).toBe('precision')
    expect(draftIssue(draftWith({ start: { year: 417, month: null, day: null, hour: null }, precision: 'month' }))?.field).toBe('precision')
  })

  it('checks the end date: needs a start, a valid range, and not before the start', () => {
    const end = { year: 416, month: null, day: null, hour: null }
    expect(draftIssue(draftWith({ end }))).toEqual(expect.objectContaining({ field: 'end', zh: '結束不能早於開始' }))
    expect(draftIssue(draftWith({ start: { year: null, month: null, day: null, hour: null }, end }))?.field).toBe('end')
    expect(draftIssue(draftWith({ end: { year: 418, month: 13, day: null, hour: null } }))?.zh).toBe('月份須介於 1 到 12')
    expect(draftIssue(draftWith({ end: { year: 417, month: 3, day: 14, hour: null } }))).toBeNull()
  })
})

describe('toInput', () => {
  it('trims the title and defaults precision to the finest filled field', () => {
    const input = toInput(draftWith({ title: '  倉庫  ', precision: null }))
    expect(input.title).toBe('倉庫')
    expect(input.precision).toBe('day')
  })

  it('drops date-only fields for an unscheduled event', () => {
    const input = toInput(draftWith({ start: { year: null, month: null, day: null, hour: null }, precision: 'day' }))
    expect(input).toMatchObject({ start: null, end: null, precision: null })
  })

  it('round-trips an existing event through draftFromEvent', () => {
    const { event } = eventOf('own')
    expect(toInput(draftFromEvent(event))).toEqual({
      title: '群組標題',
      laneId: 'l1',
      start: { year: 417, month: 3, day: 14, hour: null },
      end: null,
      precision: 'day',
      locationEntryId: null,
      sceneId: null,
      description: null,
      image: null,
      participants: ['p1'],
    })
  })
})

describe('edit routing for inherited events', () => {
  it('treats own events as fully editable', () => {
    expect(isEditable(eventOf('own'), 'title')).toBe(true)
  })

  it('makes an inherited field editable only once it is overridden', () => {
    const event = eventOf('overridden', ['title'])
    expect(isEditable(event, 'title')).toBe(true)
    expect(isEditable(event, 'description')).toBe(false)
    expect(isEditable(eventOf('group'), 'title')).toBe(false)
  })

  it('plans an update for an own event', () => {
    const input = toInput(draftWith({}))
    expect(planSave(eventOf('own'), input)).toEqual({ kind: 'update', id: 'g1', input })
  })

  it('plans one override per changed, editable field of an inherited event', () => {
    const event = eventOf('overridden', ['title', 'description'])
    const input = toInput(draftWith({ title: '新標題', description: '新描述', start: { year: 417, month: 3, day: 14, hour: null } }))
    expect(planSave(event, input)).toEqual({
      kind: 'override',
      groupEventId: 'g1',
      overrides: [
        { field: 'title', valueJson: '"新標題"' },
        { field: 'description', valueJson: '"新描述"' },
      ],
    })
  })

  it('drops changes to fields that are not overridden, so the group value stays', () => {
    const plan = planSave(eventOf('group'), toInput(draftWith({ title: '改了' })))
    expect(plan).toEqual({ kind: 'override', groupEventId: 'g1', overrides: [] })
  })
})
