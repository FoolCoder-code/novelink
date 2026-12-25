import type { EffectiveEvent, Event, EventLink, Relation, RelationAlias, RelationEnds } from '@/api/timeline'
import type { EntrySource } from '@/api/world'
import type { MockSnapshot } from './snapshots'
import type { EventEntry, SampleWorld } from './fixtures'
import type { Args, Handler, MockIpcError } from './handlers'

export const NOT_INHERITED = '請先繼承此條目 (inherit an end first)'
export const PROJECT_ONLY = '需要已連結群組的專案 (project only: the project needs an attached group)'
export const ONE_WAY_SOURCE = '這一側不可編輯 (this side is read-only for a one-way relation)'
export const DUPLICATE_ALIAS = '別名已存在 (alias already exists)'

export const DATE_FIELDS = ['start', 'end', 'precision']
export const EVENT_FIELDS = [...DATE_FIELDS, 'title', 'laneId', 'locationEntryId', 'sceneId', 'description', 'image', 'participants']

/** What the harness changed on top of the sample world. Kept per world, so each built world starts clean. */
export interface Overlay {
  inherited: Set<string>
  hiddenRelations: Set<string>
  hiddenAliases: Set<string>
  aliasTexts: Map<string, string>
  addedAliases: RelationAlias[]
  aliasSeq: number
  /** Overridden fields per group event. A cleared field is removed from the map. */
  eventFields: Map<string, Record<string, unknown>>
  /** Name overrides per entry. `null` marks an override that was cleared. */
  entryNames: Map<string, string | null>
  /** Alias switch per relation, set by `relation_set_aliases_enabled`. Absent means the sample value. */
  aliasSwitches: Map<string, boolean>
  /** Event links of the sample project, in creation order. */
  eventLinks: EventLink[]
  /** Snapshots of scenes, in creation order. */
  snapshots: MockSnapshot[]
}

const overlays = new WeakMap<SampleWorld, Overlay>()

export function arg<T>(args: Args, key: string): T {
  return args[key] as T
}

/** Refusals carry the backend's wording. The message is shown as is. */
export function notFound(message: string): MockIpcError {
  return { code: 'notFound', message }
}

export function invalid(message: string): MockIpcError {
  return { code: 'invalid', message }
}

export function overlayOf(world: SampleWorld): Overlay {
  const known = overlays.get(world)
  if (known) return known
  const eventFields = new Map<string, Record<string, unknown>>()
  for (const entry of world.eventEntries) {
    if (entry.overrides) eventFields.set(entry.id, { ...entry.overrides })
  }
  const overlay: Overlay = {
    inherited: new Set(),
    hiddenRelations: new Set(),
    hiddenAliases: new Set(),
    aliasTexts: new Map(),
    addedAliases: [],
    aliasSeq: 0,
    eventFields,
    entryNames: new Map(),
    aliasSwitches: new Map(),
    // A short chain, so the web preview shows links, link focus and the panel's Links tab with something in it.
    eventLinks: [
      { id: 'ln-seed-1', aEntryId: 'ev-arrive', aSide: 'end', bEntryId: 'ev-hire', bSide: 'start' },
      { id: 'ln-seed-2', aEntryId: 'ev-hire', aSide: 'end', bEntryId: 'ev-siege', bSide: 'start' },
      { id: 'ln-seed-3', aEntryId: 'ev-siege', aSide: 'end', bEntryId: 'ev-stone', bSide: 'start' },
    ],
    snapshots: [],
  }
  overlays.set(world, overlay)
  return overlay
}

export function requireEntry(world: SampleWorld, id: string) {
  const entry = world.entries.find((candidate) => candidate.id === id)
  if (!entry) throw notFound(`entry ${id} not found in the sample world`)
  return entry
}

/** A relation the user can still see. Hidden ones count as deleted. */
export function requireRelation(world: SampleWorld, id: string): Relation {
  const relation = world.relations.find((candidate) => candidate.id === id)
  if (!relation || overlayOf(world).hiddenRelations.has(id)) throw notFound(`relation ${id} not found in the sample world`)
  return relation
}

export function isEditable(overlay: Overlay, relation: Relation): boolean {
  return relation.origin !== 'group' || overlay.inherited.has(relation.sourceEntryId) || overlay.inherited.has(relation.targetEntryId)
}

/** The side whose values an entry holds. A one-way relation's target holds values. */
export function holdingSide(relation: Relation, entryId: string): 'source' | 'target' | null {
  if (relation.targetEntryId === entryId) return 'target'
  if (relation.sourceEntryId === entryId && relation.bidirectional) return 'source'
  return null
}

export function relationEnds(overlay: Overlay, relation: Relation, entryId: string): RelationEnds {
  const otherId = relation.sourceEntryId === entryId ? relation.targetEntryId : relation.sourceEntryId
  const own = relation.origin !== 'group' || overlay.inherited.has(entryId)
  return {
    relation,
    ownSide: own ? holdingSide(relation, entryId) : null,
    otherSide: holdingSide(relation, otherId),
    editable: isEditable(overlay, relation),
  }
}

/** One-way sources are never editable. A group side needs its holder inherited. */
export function withAliasSwitch(overlay: Overlay, relation: Relation): Relation {
  const enabled = overlay.aliasSwitches.get(relation.id)
  return enabled === undefined ? relation : { ...relation, aliasesEnabled: enabled }
}

export function requireAliasSide(overlay: Overlay, relation: Relation, side: 'source' | 'target'): void {
  if (side === 'source' && !relation.bidirectional) throw invalid(ONE_WAY_SOURCE)
  if (relation.origin === 'own') return
  const holder = side === 'target' ? relation.targetEntryId : relation.sourceEntryId
  if (!overlay.inherited.has(holder)) throw notFound(`${NOT_INHERITED}: relation alias side ${side}`)
}

export function withName<T extends { id: string; name: string; source: EntrySource }>(overlay: Overlay, row: T): T {
  if (!overlay.entryNames.has(row.id)) return row
  const name = overlay.entryNames.get(row.id)
  return name === null ? ({ ...row, source: 'group' } as T) : ({ ...row, name, source: 'overridden' } as T)
}

/** An event entry as the project reads it: group values under the project's overrides, field by field. */
export function effectiveEvent(world: SampleWorld, overlay: Overlay, entry: EventEntry): EffectiveEvent {
  const fields = world.scope === 'project' && entry.source === 'group' ? overlay.eventFields.get(entry.id) ?? {} : {}
  const pick = <T>(field: string, base: T): T => (field in fields ? (fields[field] as T) : base)
  const overriddenFields = Object.keys(fields)
  const event: Event = { rulesetId: 'gregorian',
    id: entry.id,
    title: pick('title', entry.name),
    laneId: pick('laneId', entry.laneId),
    start: pick('start', entry.when.start),
    end: pick('end', entry.when.end),
    precision: pick('precision', entry.when.precision),
    locationEntryId: pick('locationEntryId', entry.place),
    sceneId: null,
    description: pick('description', entry.description),
    image: null,
    participants: pick('participants', entry.participants),
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  }
  const source = entry.source === 'own' ? 'own' : overriddenFields.length > 0 ? 'overridden' : 'group'
  return { event, source, overriddenFields }
}

/** The world as the user sees it now. Read handlers run on this view, so every read reflects the overlay. */
export function viewOf(world: SampleWorld): SampleWorld {
  const overlay = overlayOf(world)
  return {
    ...world,
    entries: world.entries.map((entry) => withName(overlay, entry)),
    summaries: world.summaries.map((row) => withName(overlay, row)),
    events: world.eventEntries.map((entry) => effectiveEvent(world, overlay, entry)),
    relations: world.relations
      .filter((relation) => !overlay.hiddenRelations.has(relation.id))
      .map((relation) => withAliasSwitch(overlay, relation)),
    relationAliases: [...world.relationAliases, ...overlay.addedAliases]
      .filter((alias) => !overlay.hiddenAliases.has(alias.id))
      .map((alias) => ({ ...alias, text: overlay.aliasTexts.get(alias.id) ?? alias.text })),
  }
}

const READS_THROUGH_VIEW = [
  'entry_get',
  'entry_save',
  'entries_list',
  'entries_summary',
  'entry_names',
  'relation_count',
  'relations_for_entry',
  'relation_aliases_list',
  'events_list',
  'event_get',
  'event_update',
  'events_unscheduled',
]

/** Wraps the read handlers so they answer from `viewOf`. Relation ends get their own rule. */
export function withOverlayReads(handlers: Record<string, Handler>): Record<string, Handler> {
  const out: Record<string, Handler> = { ...handlers }
  for (const name of READS_THROUGH_VIEW) {
    const base = handlers[name]!
    out[name] = (args, world) => base(args, viewOf(world))
  }
  out.relation_ends_for_entry = (args, world) => {
    const overlay = overlayOf(world)
    const entryId = arg<string>(args, 'entryId')
    return world.relations
      .filter((relation) => !overlay.hiddenRelations.has(relation.id))
      .filter((relation) => relation.sourceEntryId === entryId || relation.targetEntryId === entryId)
      .map((relation) => relationEnds(overlay, withAliasSwitch(overlay, relation), entryId))
  }
  return out
}
