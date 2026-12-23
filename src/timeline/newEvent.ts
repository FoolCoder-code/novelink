import { createEvent, listLanes, type Event } from '@/api/timeline'
import { DEFAULT_RULESET_ID } from '@/db/slots'

/**
 * A new event made outside the timeline: no lane and no date yet. It takes the calendar of the top lane, so it can go on
 * the timeline's lanes later; with no lane it is Gregorian.
 * shortcut: a project whose lanes use several calendars gets the top one; add a calendar choice if writers need another.
 */
export async function createUnplacedEvent(title: string): Promise<Event> {
  const lanes = await listLanes()
  return createEvent({ title, laneId: null, rulesetId: lanes[0]?.rulesetId ?? DEFAULT_RULESET_ID, start: null, end: null, precision: null })
}
