import type { EffectiveEvent } from '@/api/timeline'
import { GREGORIAN } from './rulesetMath'

/** Whether a calendar is the built-in Gregorian one. A missing id counts as Gregorian, as events without one do. */
export function isGregorianCalendar(rulesetId: string | null | undefined): boolean {
  return rulesetId == null || rulesetId === GREGORIAN.id
}

/** The events the Gregorian timeline lays out, drags and centres on. Other calendars appear only in the event list. */
export function gregorianEvents(items: EffectiveEvent[]): EffectiveEvent[] {
  return items.filter((item) => isGregorianCalendar(item.event.rulesetId))
}
