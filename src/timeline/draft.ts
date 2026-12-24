import type { EffectiveEvent, Event, EventDate, EventInput, Lane, Precision } from '@/api/timeline'
import type { Ruleset } from '@/db/calendar'
import { DEFAULT_RULESET_ID } from '@/db/slots'
import { useCalendarStore } from '@/stores/calendar'
import { compareDates, finerPrecision, finestPrecision, precisionFits } from './date'
import { daysIn, GREGORIAN } from './rulesetMath'

/** Fields a group event can carry an override for. Same names as the backend's override list. */
export const OVERRIDABLE_FIELDS = [
  'title',
  'laneId',
  'start',
  'end',
  'precision',
  'locationEntryId',
  'sceneId',
  'description',
  'image',
  'participants',
] as const
export type EventField = (typeof OVERRIDABLE_FIELDS)[number]

/** The fields the timeline panel sets. Its save leaves every other field of the event as stored. */
const PANEL_FIELDS = ['title', 'laneId', 'start', 'end', 'precision'] as const
export type PanelField = (typeof PANEL_FIELDS)[number]

/** A date as typed into the form. A null year means the event is unscheduled. */
export interface DateDraft {
  year: number | null
  month: number | null
  day: number | null
  hour: number | null
}

export interface EventDraft {
  title: string
  start: DateDraft
  end: DateDraft
  precision: Precision | null
  laneId: string | null
  /** The event's calendar, which equals its lane's calendar. */
  rulesetId: string
}

export interface DraftIssue {
  field: 'title' | 'start' | 'end' | 'precision'
  zh: string
  en: string
}

const EMPTY_DATE: DateDraft = { year: null, month: null, day: null, hour: null }

export function emptyDraft(laneId: string | null = null, rulesetId: string = DEFAULT_RULESET_ID): EventDraft {
  return {
    title: '',
    start: { ...EMPTY_DATE },
    end: { ...EMPTY_DATE },
    precision: null,
    laneId,
    rulesetId,
  }
}

export function draftFromEvent(event: Event): EventDraft {
  return {
    title: event.title,
    start: dateDraft(event.start),
    end: dateDraft(event.end),
    precision: event.precision,
    laneId: event.laneId,
    rulesetId: eventRulesetId(event),
  }
}

export function dateDraft(date: EventDate | null): DateDraft {
  return date ? { ...date } : { ...EMPTY_DATE }
}

export function toDate(draft: DateDraft): EventDate | null {
  if (draft.year === null) return null
  return { year: draft.year, month: draft.month, day: draft.day, hour: draft.hour }
}

/** First problem in a typed date on the given calendar, or null. `field` tags which form field to mark. */
function dateIssue(date: DateDraft, field: 'start' | 'end', ruleset: Ruleset): DraftIssue | null {
  if (date.year === null) {
    if (date.month !== null || date.day !== null || date.hour !== null) {
      return { field, zh: '未填年份時不能填月、日或時', en: 'Fill in a year before the month, day or hour' }
    }
    return null
  }
  if (!Number.isInteger(date.year)) return { field, zh: '年份必須為整數', en: 'Year must be a whole number' }
  const { month, day, hour } = date
  const monthMax = ruleset.months.length
  if (month !== null && (!Number.isInteger(month) || month < 1 || month > monthMax)) {
    return { field, zh: `月份須介於 1 到 ${monthMax}`, en: `Month must be 1 to ${monthMax}` }
  }
  const dayMax = month === null ? 31 : daysIn(ruleset, month - 1, date.year)
  if (day !== null && (!Number.isInteger(day) || day < 1 || day > dayMax)) {
    return { field, zh: `日須介於 1 到 ${dayMax}`, en: `Day must be 1 to ${dayMax}` }
  }
  const hourMax = ruleset.hoursPerDay - 1
  if (hour !== null && (!Number.isInteger(hour) || hour < 0 || hour > hourMax)) {
    return { field, zh: `時須介於 0 到 ${hourMax}`, en: `Hour must be 0 to ${hourMax}` }
  }
  if (date.day !== null && date.month === null) {
    return { field, zh: '填日之前須先填月', en: 'Fill in the month before the day' }
  }
  if (date.hour !== null && date.day === null) {
    return { field, zh: '填時之前須先填日', en: 'Fill in the day before the hour' }
  }
  return null
}

/** The draft's calendar from the store. Undefined until it loads, which reads as Gregorian. */
function storedRuleset(rulesetId: string): Ruleset | undefined {
  return useCalendarStore().rulesets.find((ruleset) => ruleset.id === rulesetId)
}

/** The first problem in a draft, in form order. Mirrors the backend rules in `events::validate`. */
export function draftIssue(draft: EventDraft, ruleset = storedRuleset(draft.rulesetId)): DraftIssue | null {
  if (draft.title.trim() === '') return { field: 'title', zh: '標題不可為空', en: 'Title is required' }
  return dateRangeIssue(draft.start, draft.end, draft.precision, ruleset)
}

/** The first problem in a start, end and precision, in form order. Used by the date pickers too. Null ruleset is Gregorian. */
export function dateRangeIssue(
  start: DateDraft,
  end: DateDraft,
  precision: Precision | null,
  ruleset: Ruleset = GREGORIAN,
): DraftIssue | null {
  const unscheduled = start.year === null
  if (unscheduled && end.year !== null) {
    return { field: 'end', zh: '未排程事件不能有結束日期', en: 'An unscheduled event has no end date' }
  }
  const startIssue = dateIssue(start, 'start', ruleset)
  if (startIssue) return startIssue
  if (unscheduled) return null
  const startDate = toDate(start)!
  if (precision !== null && !precisionFits(precision, startDate)) {
    return { field: 'precision', zh: '精度不能細於已填的日期欄位', en: 'Precision cannot be finer than the date fields' }
  }
  const endIssue = dateIssue(end, 'end', ruleset)
  if (endIssue) return endIssue
  if (end.year === null) return null
  if (compareDates(toDate(end)!, startDate) < 0) {
    return { field: 'end', zh: '結束早於開始', en: 'End is before start' }
  }
  return null
}

/** The calendar a lane's events use. Gregorian without a lane. */
export function laneRulesetId(lanes: Lane[], laneId: string | null): string {
  return lanes.find((lane) => lane.id === laneId)?.rulesetId ?? DEFAULT_RULESET_ID
}

/** The calendar an event keeps. A null calendar is Gregorian. */
export function eventRulesetId(event: Event): string {
  return event.rulesetId ?? DEFAULT_RULESET_ID
}

/** Shown when an event would move onto a lane of another calendar. */
export const CALENDAR_MISMATCH = { zh: '事件的曆法必須與軌道相同', en: 'The event calendar must match its lane calendar' }

/** The issue when the lane uses another calendar than the event keeps, or null. No lane never mismatches. */
export function calendarIssue(lanes: Lane[], laneId: string | null, rulesetId: string): { zh: string; en: string } | null {
  const lane = lanes.find((candidate) => candidate.id === laneId)
  return lane && lane.rulesetId !== rulesetId ? CALENDAR_MISMATCH : null
}

/** The payload for a valid draft. Call `draftIssue` first. */
function finestOf(start: EventDate, end: EventDate | null): Precision {
  return end ? finerPrecision(finestPrecision(start), finestPrecision(end)) : finestPrecision(start)
}

export function toInput(draft: EventDraft, rulesetId: string): EventInput {
  const start = toDate(draft.start)
  return {
    title: draft.title.trim(),
    laneId: draft.laneId,
    rulesetId,
    start,
    end: start ? toDate(draft.end) : null,
    // A typed end finer than the start, such as an end hour, sets the precision too.
    precision: start ? (draft.precision ?? finestOf(start, toDate(draft.end))) : null,
  }
}

/** Whether a field can be edited. Inherited events open read-only, and each field opts in by override. */
export function isEditable(event: EffectiveEvent, field: EventField): boolean {
  return event.source === 'own' || event.overriddenFields.includes(field)
}

/** An inherited event's write: the fields to set and the fields to clear. It goes to the backend as one call. */
export interface OverridePlan {
  kind: 'override'
  groupEventId: string
  set: Partial<Record<EventField, unknown>>
  clear: EventField[]
}

export type SavePlan = { kind: 'update'; id: string; input: EventInput } | OverridePlan

/** Own events update in place. Inherited events set every changed, editable field in one plan. */
export function planSave(event: EffectiveEvent, input: EventInput): SavePlan {
  if (event.source === 'own') return { kind: 'update', id: event.event.id, input }
  const set: Partial<Record<EventField, unknown>> = {}
  for (const field of PANEL_FIELDS) {
    if (isEditable(event, field) && JSON.stringify(input[field]) !== JSON.stringify(event.event[field])) set[field] = input[field]
  }
  return { kind: 'override', groupEventId: event.event.id, set, clear: [] }
}
