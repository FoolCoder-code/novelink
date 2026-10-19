import { computed, ref, type Ref } from 'vue'
import type { EffectiveEvent, Lane } from '@/api/timeline'
import type { Ruleset } from '@/db/calendar'
import { eventRulesetId } from './draft'
import { pxPerYear as pxPerYearAt, syncPosition } from './syncAxis'
import { GREGORIAN, yearHours } from './rulesetMath'
import { pxPerYear as scalePxPerYear, type Scale } from './scale'

/** One timeline block: a calendar with its ruleset. */
export interface CalendarBlock {
  id: string
  name: string
  ruleset: Ruleset
}

/**
 * Gregorian first, then the other calendars a lane or an event uses, by name. A calendar missing from `rulesets` is
 * laid out as Gregorian under its id until its ruleset loads, so its events stay on the page.
 */
export function calendarBlocks(lanes: Lane[], events: EffectiveEvent[], rulesets: Ruleset[]): CalendarBlock[] {
  const used = new Set([...lanes.map((lane) => lane.rulesetId), ...events.map((item) => eventRulesetId(item.event))])
  used.delete(GREGORIAN.id)
  const others = [...used]
    .map((id) => rulesets.find((ruleset) => ruleset.id === id) ?? { ...GREGORIAN, id, name: id })
    .sort((a, b) => a.name.localeCompare(b.name))
  return [GREGORIAN, ...others].map((ruleset) => ({ id: ruleset.id, name: ruleset.name, ruleset }))
}

/** Pixels per hour on the Gregorian reference at this scale and zoom. Synced blocks all share it. */
export function sharedPxPerHour(scale: Scale, zoom: number): number {
  return (scalePxPerYear(scale) * zoom) / yearHours(GREGORIAN)
}

/** The zoom that gives a calendar's block the shared pixels per hour. */
export function syncedZoom(pxPerHour: number, scale: Scale, ruleset: Ruleset): number {
  return pxPerYearAt(pxPerHour, ruleset) / scalePxPerYear(scale, ruleset)
}

/** Moves a view start to the same instant on another calendar's axis. */
export function syncedStart(start: number, from: Ruleset, to: Ruleset): number {
  return syncPosition({
    position: start,
    from: { ruleset: from, offsetHours: from.offsetHours },
    to: { ruleset: to, offsetHours: to.offsetHours },
  })
}

/** The page's calendar blocks, each with its lanes, events, view start and zoom. Sync moves every block with one pan. */
export function useCalendarBlocks(deps: {
  lanes: Ref<Lane[]>
  events: Ref<EffectiveEvent[]>
  rulesets: Ref<Ruleset[]>
  scale: Ref<Scale>
  zoom: Ref<number>
  sync: Ref<boolean>
}) {
  const blocks = computed(() => calendarBlocks(deps.lanes.value, deps.events.value, deps.rulesets.value))
  const viewStarts = ref<Record<string, number>>({})
  /** A single block keeps the page zoom, so the page looks as it did with Gregorian alone. */
  const synced = computed(() => deps.sync.value && blocks.value.length > 1)

  function lanesOf(id: string): Lane[] {
    return deps.lanes.value.filter((lane) => lane.rulesetId === id)
  }

  function eventsOf(id: string): EffectiveEvent[] {
    return deps.events.value.filter((item) => eventRulesetId(item.event) === id)
  }

  function viewStartOf(id: string): number | null {
    return viewStarts.value[id] ?? null
  }

  function zoomOf(block: CalendarBlock): number {
    if (!synced.value) return deps.zoom.value
    return syncedZoom(sharedPxPerHour(deps.scale.value, deps.zoom.value), deps.scale.value, block.ruleset)
  }

  /** Records a block's view start. While synced, every block moves to the same instant. */
  function pan(id: string, start: number) {
    const from = blocks.value.find((block) => block.id === id)?.ruleset
    if (!synced.value || !from) {
      viewStarts.value = { ...viewStarts.value, [id]: start }
      return
    }
    viewStarts.value = Object.fromEntries(
      blocks.value.map((block) => [block.id, block.id === id ? start : syncedStart(start, from, block.ruleset)]),
    )
  }

  return { blocks, lanesOf, eventsOf, viewStartOf, zoomOf, pan }
}
