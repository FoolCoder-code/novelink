import { compareNames } from '@/utils/names'
import type { EffectiveEvent } from '@/api/timeline'
import { compareDates } from './date'

export type SortKey = 'date' | 'title' | 'created'

/** Scheduled events by start, unscheduled after them. Ties and unscheduled events keep creation order. */
export function sortEvents(items: EffectiveEvent[], sort: SortKey): EffectiveEvent[] {
  const created = (a: EffectiveEvent, b: EffectiveEvent) => a.event.createdAt - b.event.createdAt
  if (sort === 'title') return [...items].sort((a, b) => compareNames(a.event.title, b.event.title))
  if (sort === 'created') return [...items].sort(created)
  return [...items].sort((a, b) => {
    const [sa, sb] = [a.event.start, b.event.start]
    if (sa && sb) return compareDates(sa, sb) || created(a, b)
    if (sa || sb) return sa ? -1 : 1
    return created(a, b)
  })
}
