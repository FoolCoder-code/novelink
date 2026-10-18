import type { Handler } from './handlers'
import { DATE_FIELDS, EVENT_FIELDS, arg, invalid, notFound, overlayOf, requireEntry, withName } from './overlay'

export const entryNameOverrideSet: Handler = (args, world) => {
  const id = arg<string>(args, 'entryId')
  const name = arg<string>(args, 'name').trim()
  const entry = requireEntry(world, id)
  if (name === '') throw invalid('名稱不可為空 (name is required)')
  const overlay = overlayOf(world)
  overlay.entryNames.set(id, name)
  return withName(overlay, entry)
}

export const entryNameOverrideClear: Handler = (args, world) => {
  const id = arg<string>(args, 'entryId')
  const entry = requireEntry(world, id)
  const overlay = overlayOf(world)
  overlay.entryNames.set(id, null)
  return withName(overlay, entry)
}

/** Mirrors the backend: only group events in an attached project, one write, start/end/precision together. */
export const eventOverridesApply: Handler = (args, world) => {
  const eventId = arg<string>(args, 'eventId')
  const set = arg<Record<string, unknown>>(args, 'set')
  const clear = arg<string[]>(args, 'clear')
  const found = world.eventEntries.find((candidate) => candidate.id === eventId)
  if (world.scope !== 'project' || !found || found.source === 'own') throw notFound(`group event ${eventId} not found in the sample world`)
  const changed = [...Object.keys(set), ...clear]
  for (const field of changed) {
    if (!EVENT_FIELDS.includes(field)) throw invalid(`unknown event field ${field}`)
  }
  if (clear.some((field) => field in set)) throw invalid('a field cannot be set and cleared in one change')
  const overlay = overlayOf(world)
  const fields: Record<string, unknown> = { ...overlay.eventFields.get(eventId) }
  for (const field of clear) delete fields[field]
  Object.assign(fields, set)
  const dated = DATE_FIELDS.filter((field) => field in fields).length
  if (changed.some((field) => DATE_FIELDS.includes(field)) && dated !== 0 && dated !== DATE_FIELDS.length) {
    throw invalid('start, end and precision are overridden together')
  }
  overlay.eventFields.set(eventId, fields)
}
