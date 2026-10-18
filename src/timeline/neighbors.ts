import type { EffectiveEvent } from '@/api/timeline'
import { ordinal } from './date'

export interface LaneNeighbors {
  previous: EffectiveEvent | null
  next: EffectiveEvent | null
}

const NONE: LaneNeighbors = { previous: null, next: null }

/** Orders by start, then id, so events that share a start keep a fixed order. */
function byStart(a: EffectiveEvent, b: EffectiveEvent): number {
  const diff = ordinal(a.event.start!) - ordinal(b.event.start!)
  if (diff !== 0) return diff
  return a.event.id < b.event.id ? -1 : a.event.id > b.event.id ? 1 : 0
}

/** The scheduled events just before and after the selected one on its lane. Unscheduled and hidden-lane events are skipped. */
export function laneNeighbors(events: EffectiveEvent[], selectedId: string, isHidden: (laneId: string | null) => boolean): LaneNeighbors {
  const selected = events.find((e) => e.event.id === selectedId)
  if (!selected || selected.event.start === null || isHidden(selected.event.laneId)) return NONE
  const lane = events
    .filter((e) => e.event.start !== null && e.event.laneId === selected.event.laneId && !isHidden(e.event.laneId))
    .sort(byStart)
  const index = lane.findIndex((e) => e.event.id === selectedId)
  return { previous: lane[index - 1] ?? null, next: lane[index + 1] ?? null }
}
