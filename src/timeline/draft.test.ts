import { describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { EffectiveEvent, EventDate, Event, Lane, Precision } from '@/api/timeline'
import type { Ruleset } from '@/db/calendar'
import { useCalendarStore } from '@/stores/calendar'
import { MAX_YEAR, rangeIssue } from './drag'
import { ghostSpan } from './ghost'
import { GREGORIAN } from './rulesetMath'
import {
  draftFromEvent,
  dateRangeIssue,
  draftIssue,
  emptyDraft,
  eventRulesetId,
  isEditable,
  laneRulesetId,
  planSave,
  toInput,
  type DateDraft,
  type EventDraft,
} from './draft'

function draftWith(patch: Partial<EventDraft>): EventDraft {
  return { ...emptyDraft('l1'), title: '倉庫之夜', start: { year: 417, month: 3, day: 14, hour: null }, precision: 'day', ...patch }
}

function eventOf(source: EffectiveEvent['source'], overridden: string[] = []): EffectiveEvent {
  const event: Event = { rulesetId: null,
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

setActivePinia(createPinia())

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
    expect(draftIssue(draftWith({ end }))).toEqual(expect.objectContaining({ field: 'end', zh: '結束早於開始', en: 'End is before start' }))
    expect(draftIssue(draftWith({ start: { year: null, month: null, day: null, hour: null }, end }))?.field).toBe('end')
    expect(draftIssue(draftWith({ end: { year: 418, month: 13, day: null, hour: null } }))?.zh).toBe('月份須介於 1 到 12')
    expect(draftIssue(draftWith({ end: { year: 417, month: 3, day: 14, hour: null } }))).toBeNull()
  })
})

describe('toInput', () => {
  it('takes the calendar it is given', () => {
    expect(toInput(draftWith({}), 'rs-dune').rulesetId).toBe('rs-dune')
  })

  it('trims the title and defaults precision to the finest filled field', () => {
    const input = toInput(draftWith({ title: '  倉庫  ', precision: null }), 'gregorian')
    expect(input.title).toBe('倉庫')
    expect(input.precision).toBe('day')
  })

  it('drops date-only fields for an unscheduled event', () => {
    const input = toInput(draftWith({ start: { year: null, month: null, day: null, hour: null }, precision: 'day' }), 'gregorian')
    expect(input).toMatchObject({ start: null, end: null, precision: null })
  })

  it('round-trips an existing event through draftFromEvent', () => {
    const { event } = eventOf('own')
    expect(toInput(draftFromEvent(event), 'gregorian')).toEqual({
      title: '群組標題',
      laneId: 'l1',
      start: { year: 417, month: 3, day: 14, hour: null },
      end: null,
      precision: 'day',
      rulesetId: 'gregorian',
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
    const input = toInput(draftWith({}), 'gregorian')
    expect(planSave(eventOf('own'), input)).toEqual({ kind: 'update', id: 'g1', input })
  })

  it('plans one set holding every changed, editable panel field of an inherited event', () => {
    const event = eventOf('overridden', ['title', 'start', 'description'])
    const start = { year: 418, month: 3, day: 14, hour: null }
    const input = toInput(draftWith({ title: '新標題', start }), 'gregorian')
    expect(planSave(event, input)).toStrictEqual({
      kind: 'override',
      groupEventId: 'g1',
      set: { title: '新標題', start },
      clear: [],
    })
  })

  it('never sets the description or participants of an inherited event from the panel', () => {
    const event = eventOf('overridden', ['title', 'description', 'participants'])
    const plan = planSave(event, toInput(draftWith({ title: '改了' }), 'gregorian'))
    expect(plan).toStrictEqual({ kind: 'override', groupEventId: 'g1', set: { title: '改了' }, clear: [] })
  })

  it('drops changes to fields that are not overridden, so the group value stays', () => {
    const plan = planSave(eventOf('group'), toInput(draftWith({ title: '改了' }), 'gregorian'))
    expect(plan).toEqual({ kind: 'override', groupEventId: 'g1', set: {}, clear: [] })
  })
})

/**
 * Shared validation vectors. Each verdict was derived by reading `events::validate` in src-tauri/src/db/events.rs,
 * not by running it. `ok` means the backend accepts. Days are checked against their month's length, so Feb 30 and
 * Feb 29 in a common year are refused. The partial-end row is a TS-only rule.
 */
const VECTORS: { name: string; start: DateDraft; end?: DateDraft; precision?: Precision; title?: string; verdict: 'ok' | 'reject' }[] = [
  { name: 'Feb 30', start: date(417, 2, 30), precision: 'day', verdict: 'reject' },
  { name: 'Feb 29 in a common year', start: date(417, 2, 29), precision: 'day', verdict: 'reject' },
  { name: 'Feb 29 in a leap year', start: date(416, 2, 29), precision: 'day', verdict: 'ok' },
  { name: 'negative year', start: date(-5, 6, 1), precision: 'month', verdict: 'ok' },
  { name: 'hour 24', start: date(417, 1, 1, 24), precision: 'hour', verdict: 'reject' },
  { name: 'end equals start', start: date(417, 1, 1), end: date(417, 1, 1), precision: 'day', verdict: 'ok' },
  { name: 'end before start', start: date(417, 2), end: date(417, 1), precision: 'month', verdict: 'reject' },
  { name: 'negative end before start', start: date(-5, 1), end: date(-6, 1), precision: 'month', verdict: 'reject' },
  { name: 'point event', start: date(417, 3), precision: 'month', verdict: 'ok' },
  { name: 'day without month', start: { year: 417, month: null, day: 5, hour: null }, precision: 'day', verdict: 'reject' },
  { name: 'hour without day', start: { year: 417, month: 1, day: null, hour: 5 }, precision: 'hour', verdict: 'reject' },
  { name: 'precision finer than fields', start: date(417, 3), precision: 'day', verdict: 'reject' },
  { name: 'empty title', start: date(417, 3), precision: 'month', title: '  ', verdict: 'reject' },
  { name: 'end with no start', start: date(null), end: date(417, 1), verdict: 'reject' },
  { name: 'end month without year', start: date(417, 1), end: { year: null, month: 3, day: null, hour: null }, precision: 'month', verdict: 'reject' },
]

function date(year: number | null, month: number | null = null, day: number | null = null, hour: number | null = null): DateDraft {
  return { year, month, day, hour }
}

function draftOf(vector: (typeof VECTORS)[number]): EventDraft {
  return {
    ...emptyDraft('l1'),
    title: vector.title ?? 'T',
    start: vector.start,
    end: vector.end ?? date(null),
    precision: vector.precision ?? null,
  }
}

const verdict = (issue: unknown) => (issue === null ? 'ok' : 'reject')
const LANES: Lane[] = [{ rulesetId: 'gregorian', id: 'l1', name: '主線', sort: 0, shape: 'circle', color: null, origin: 'own' }]

describe('the form, the save path and the ghost agree on shared vectors', () => {
  it.each(VECTORS.map((vector) => [vector.name, vector] as const))('%s', (_name, vector) => {
    const draft = draftOf(vector)
    expect(verdict(draftIssue(draft))).toBe(vector.verdict)
    if (vector.start.year !== null) {
      const span = { start: { ...vector.start } as EventDate, end: vector.end?.year != null ? ({ ...vector.end } as EventDate) : null }
      expect(verdict(rangeIssue(span) ?? draftIssue(draft))).toBe(vector.verdict)
    }
    if (vector.title === undefined) expect(ghostSpan(draft, LANES, 'day', 1, 0, 10) === null ? 'reject' : 'ok').toBe(vector.verdict)
  })
})

describe('year bounds are a UI limit, wider than the backend', () => {
  it('accepts MAX_YEAR in the form and ghost, and the save path accepts it too', () => {
    const draft = draftOf({ name: 'max', start: date(MAX_YEAR, 3), precision: 'month', verdict: 'ok' })
    expect(verdict(draftIssue(draft))).toBe('ok')
    expect(verdict(rangeIssue({ start: { year: MAX_YEAR, month: 3, day: null, hour: null }, end: null }))).toBe('ok')
  })

  it('rejects MAX_YEAR+1 on the save path only, because the drag clamps there; the backend accepts it', () => {
    const past = { year: MAX_YEAR + 1, month: null, day: null, hour: null }
    expect(verdict(draftIssue(draftOf({ name: 'past', start: date(MAX_YEAR + 1), precision: 'year', verdict: 'ok' })))).toBe('ok')
    expect(rangeIssue({ start: past, end: null })).not.toBeNull()
  })
})

describe('laneRulesetId and eventRulesetId', () => {
  const lanes: Lane[] = [{ id: 'l1', name: '沙丘', sort: 0, shape: 'circle', color: null, origin: 'own', rulesetId: 'rs-dune' }]

  it('reads the calendar of the lane, Gregorian without a lane', () => {
    expect(laneRulesetId(lanes, 'l1')).toBe('rs-dune')
    expect(laneRulesetId(lanes, null)).toBe('gregorian')
  })

  it('keeps the stored calendar of an event, Gregorian when it has none', () => {
    expect(eventRulesetId(eventOf('own').event)).toBe('gregorian')
    expect(eventRulesetId({ ...eventOf('own').event, rulesetId: 'rs-dune' })).toBe('rs-dune')
  })
})

describe('dateRangeIssue', () => {
  const blank = { year: null, month: null, day: null, hour: null }

  it('reports an end before the start without a title', () => {
    const start = { year: 417, month: 3, day: 14, hour: null }
    expect(dateRangeIssue(start, { year: 416, month: null, day: null, hour: null }, 'day')).toEqual({
      field: 'end',
      zh: '結束早於開始',
      en: 'End is before start',
    })
    expect(dateRangeIssue(start, { year: 417, month: 3, day: 14, hour: null }, 'day')).toBeNull()
    expect(dateRangeIssue(blank, { year: 417, month: null, day: null, hour: null }, null)?.field).toBe('end')
  })
})

describe('calendar on the draft', () => {
  it('starts on the given calendar, Gregorian by default', () => {
    expect(emptyDraft().rulesetId).toBe('gregorian')
    expect(emptyDraft('l1', 'moon').rulesetId).toBe('moon')
  })

  it('keeps an existing event on its own calendar, even without a lane', () => {
    const { event } = eventOf('own')
    expect(draftFromEvent({ ...event, laneId: null, rulesetId: 'moon' }).rulesetId).toBe('moon')
    expect(draftFromEvent({ ...event, laneId: null, rulesetId: null }).rulesetId).toBe('gregorian')
  })
})

const CUSTOM: Ruleset = {
  id: 'rs-20',
  name: '二十時曆',
  hoursPerDay: 20,
  minutesPerHour: 60,
  months: Array.from({ length: 13 }, (_, i) => ({ name: `${i + 1}月`, days: 28 })),
  leap: 'none',
  offsetHours: 0,
}
const NO_DATE: DateDraft = { year: null, month: null, day: null, hour: null }
const at = (year: number, month: number | null, day: number | null, hour: number | null): DateDraft => ({ year, month, day, hour })

describe('dateRangeIssue on a custom calendar', () => {
  it('accepts month 13, day 28 of a 28-day month and hour 19', () => {
    expect(dateRangeIssue(at(417, 13, 28, 19), NO_DATE, null, CUSTOM)).toBeNull()
  })

  it('refuses month 14, day 29 of a 28-day month and hour 20', () => {
    expect(dateRangeIssue(at(417, 14, 1, null), NO_DATE, null, CUSTOM)?.field).toBe('start')
    expect(dateRangeIssue(at(417, 13, 29, null), NO_DATE, null, CUSTOM)?.field).toBe('start')
    expect(dateRangeIssue(at(417, 13, 28, 20), NO_DATE, null, CUSTOM)?.field).toBe('start')
  })
})

describe('range messages state the calendar numbers', () => {
  it('names the 13 months, the 28 days of the month and the 19 hours of a 20-hour calendar', () => {
    expect(dateRangeIssue(at(417, 14, 1, null), NO_DATE, null, CUSTOM)).toEqual({
      field: 'start',
      zh: '月份須介於 1 到 13',
      en: 'Month must be 1 to 13',
    })
    expect(dateRangeIssue(at(417, 13, 29, null), NO_DATE, null, CUSTOM)).toEqual({
      field: 'start',
      zh: '日須介於 1 到 28',
      en: 'Day must be 1 to 28',
    })
    expect(dateRangeIssue(at(417, 13, 28, 20), NO_DATE, null, CUSTOM)).toEqual({
      field: 'start',
      zh: '時須介於 0 到 19',
      en: 'Hour must be 0 to 19',
    })
  })

  it('names the length of the chosen Gregorian month in the day message', () => {
    expect(dateRangeIssue(at(417, 2, 29, null), NO_DATE, null, GREGORIAN)?.zh).toBe('日須介於 1 到 28')
    expect(dateRangeIssue(at(416, 2, 30, null), NO_DATE, null, GREGORIAN)?.zh).toBe('日須介於 1 到 29')
    expect(dateRangeIssue(at(417, 4, 31, null), NO_DATE, null, GREGORIAN)).toEqual({
      field: 'start',
      zh: '日須介於 1 到 30',
      en: 'Day must be 1 to 30',
    })
    expect(dateRangeIssue(at(417, 4, 30, 24), NO_DATE, null, GREGORIAN)).toEqual({
      field: 'start',
      zh: '時須介於 0 到 23',
      en: 'Hour must be 0 to 23',
    })
  })
})

describe('dateRangeIssue on Gregorian', () => {
  it('keeps leap days, 31-day months and hours 0 to 23', () => {
    expect(dateRangeIssue(at(416, 2, 29, null), NO_DATE, null, GREGORIAN)).toBeNull()
    expect(dateRangeIssue(at(417, 2, 29, null), NO_DATE, null, GREGORIAN)?.field).toBe('start')
    expect(dateRangeIssue(at(417, 4, 31, null), NO_DATE, null, GREGORIAN)?.field).toBe('start')
    expect(dateRangeIssue(at(417, 4, 30, 23), NO_DATE, null, GREGORIAN)).toBeNull()
    expect(dateRangeIssue(at(417, 4, 30, 24), NO_DATE, null, GREGORIAN)?.field).toBe('start')
  })

  it('refuses month 13 and treats a missing ruleset as Gregorian', () => {
    expect(dateRangeIssue(at(417, 13, null, null), NO_DATE, null)?.zh).toBe('月份須介於 1 到 12')
    expect(dateRangeIssue(at(417, 13, null, null), NO_DATE, null, GREGORIAN)?.zh).toBe('月份須介於 1 到 12')
  })
})

describe('draftIssue reads the draft calendar from the store', () => {
  it('uses the stored calendar of the draft', () => {
    useCalendarStore().rulesets = [{ ...CUSTOM, origin: 'project', yearHours: 560 }]
    expect(draftIssue(draftWith({ rulesetId: 'rs-20', start: at(417, 13, 28, 19) }))).toBeNull()
    expect(draftIssue(draftWith({ rulesetId: 'rs-20', start: at(417, 14, null, null) }))?.field).toBe('start')
    expect(draftIssue(draftWith({ start: at(417, 13, null, null) }))?.field).toBe('start')
  })
})
