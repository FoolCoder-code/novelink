import type { EventLink, EventSide } from '@/api/timeline'
import type { Handler } from './handlers'
import { arg, invalid, notFound, overlayOf } from './overlay'

export const eventLinkList: Handler = (_args, world) => structuredClone(overlayOf(world).eventLinks)

/** Mirrors the backend: own events only, and an event cannot link to itself. */
export const eventLinkCreate: Handler = (args, world) => {
  const aEntryId = arg<string>(args, 'aEntryId')
  const bEntryId = arg<string>(args, 'bEntryId')
  const aSide = arg<EventSide>(args, 'aSide')
  const bSide = arg<EventSide>(args, 'bSide')
  for (const id of [aEntryId, bEntryId]) {
    const found = world.eventEntries.find((candidate) => candidate.id === id)
    if (!found) throw notFound(`event ${id} not found in the sample world`)
    if (found.source !== 'own') throw invalid('only own events can be linked (group events are read-only here)')
  }
  if (aEntryId === bEntryId) throw invalid('an event cannot link to itself')
  const overlay = overlayOf(world)
  const link: EventLink = { id: `ln-${overlay.eventLinks.length + 1}`, aEntryId, aSide, bEntryId, bSide }
  overlay.eventLinks.push(link)
  return structuredClone(link)
}

export const eventLinkDelete: Handler = (args, world) => {
  const id = arg<string>(args, 'id')
  const links = overlayOf(world).eventLinks
  const index = links.findIndex((link) => link.id === id)
  if (index === -1) throw notFound(`event link ${id} not found`)
  links.splice(index, 1)
}
