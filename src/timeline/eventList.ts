import type { EffectiveEvent, Lane } from '@/api/timeline'
import { sortEvents } from './list'
import { originOf, type TimelineOrigin } from './origin'
import { GREGORIAN } from './rulesetMath'

export type ListGroup = 'none' | 'lane' | 'origin'
export type ListSort = 'date' | 'title' | 'lane'
export type ScheduleFilter = 'all' | 'scheduled' | 'unscheduled'
/** `plain` is an event with no origin icon. */
export type SourceFilter = 'all' | TimelineOrigin | 'plain'

export interface ListQuery {
  /** `all`, a lane id, or `NO_LANE`. */
  lane: string
  /** `all`, or a ruleset id. */
  calendar: string
  source: SourceFilter
  text: string
  schedule: ScheduleFilter
  sort: ListSort
  group: ListGroup
}

export interface ListBucket {
  key: string
  items: EffectiveEvent[]
}

export const NO_LANE = '__none'
export const DEFAULT_QUERY: ListQuery = { lane: 'all', calendar: 'all', source: 'all', text: '', schedule: 'all', sort: 'date', group: 'none' }

const ORIGIN_ORDER: (TimelineOrigin | 'plain')[] = ['overridden', 'inherited', 'project', 'plain']

/** The lane an event is listed under: its id when the lane exists, otherwise the none lane. */
export function laneKeyOf(laneId: string | null, lanes: Lane[]): string {
  return laneId !== null && lanes.some((lane) => lane.id === laneId) ? laneId : NO_LANE
}

/** The calendar an event is written in. A null ruleset is Gregorian. */
export function calendarOf(item: EffectiveEvent): string {
  return item.event.rulesetId ?? GREGORIAN.id
}

/** The calendars used by the lanes and the events, each once. */
export function calendarsOf(items: EffectiveEvent[], lanes: Lane[]): string[] {
  return [...new Set([...lanes.map((lane) => lane.rulesetId), ...items.map(calendarOf)])]
}

function originKeyOf(item: EffectiveEvent, projectScope: boolean): TimelineOrigin | 'plain' {
  return originOf(item.source, projectScope) ?? 'plain'
}

/** Keeps the events that pass every filter. Text matches the title, ignoring case and outer spaces. */
export function filterEvents(
  items: EffectiveEvent[],
  query: Pick<ListQuery, 'lane' | 'calendar' | 'source' | 'text' | 'schedule'>,
  lanes: Lane[],
  projectScope: boolean,
): EffectiveEvent[] {
  const text = query.text.trim().toLowerCase()
  return items.filter((item) => {
    if (query.calendar !== 'all' && calendarOf(item) !== query.calendar) return false
    if (query.lane !== 'all' && laneKeyOf(item.event.laneId, lanes) !== query.lane) return false
    if (query.source !== 'all' && originKeyOf(item, projectScope) !== query.source) return false
    if (query.schedule === 'scheduled' && item.event.start === null) return false
    if (query.schedule === 'unscheduled' && item.event.start !== null) return false
    return text === '' || item.event.title.toLowerCase().includes(text)
  })
}

/** By start, title, or lane order. Ties keep the date order, so every key is stable. */
export function sortEventList(items: EffectiveEvent[], sort: ListSort, lanes: Lane[]): EffectiveEvent[] {
  if (sort !== 'lane') return sortEvents(items, sort)
  const rank = (item: EffectiveEvent) => {
    const index = lanes.findIndex((lane) => lane.id === item.event.laneId)
    return index < 0 ? lanes.length : index
  }
  return [...sortEvents(items, 'date')].sort((a, b) => rank(a) - rank(b))
}

/** Buckets keep their input order. Lane buckets follow lane order, origin buckets a fixed order, and empty buckets are left out. */
export function groupEvents(items: EffectiveEvent[], group: ListGroup, lanes: Lane[], projectScope: boolean): ListBucket[] {
  if (group === 'none') return items.length ? [{ key: 'all', items }] : []
  const keyOf = group === 'lane' ? (item: EffectiveEvent) => laneKeyOf(item.event.laneId, lanes) : (item: EffectiveEvent) => originKeyOf(item, projectScope)
  const order = group === 'lane' ? [...lanes.map((lane) => lane.id), NO_LANE] : ORIGIN_ORDER
  return order
    .map((key) => ({ key, items: items.filter((item) => keyOf(item) === key) }))
    .filter((bucket) => bucket.items.length > 0)
}

/** Filters, then sorts, then groups. */
export function arrangeEvents(items: EffectiveEvent[], query: ListQuery, lanes: Lane[], projectScope: boolean): ListBucket[] {
  const filtered = filterEvents(items, query, lanes, projectScope)
  return groupEvents(sortEventList(filtered, query.sort, lanes), query.group, lanes, projectScope)
}
