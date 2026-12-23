import { call } from './ipc'
import { recordSaved } from '@/stores/saveStamp'
import type { Shape } from '@/db/entityVisual'

export interface Relation {
  id: string
  sourceEntryId: string
  targetEntryId: string
  kind: string
  createdAt: number
  bidirectional: boolean
  /** False hides the relation's alias values. Mentions of them show the source's shared alias for the holder instead. */
  aliasesEnabled: boolean
  /** Where the relation lives. Absent means own; `group` is read-only in a project. */
  origin?: 'own' | 'group'
}

export interface RelationAlias {
  id: string
  relationId: string
  text: string
  sort: number
  side: 'source' | 'target'
}

export type AliasKind = 'entry' | 'relation'

export interface AliasValue {
  id: string
  text: string
  sort: number
}

/**
 * A relation as one entry sees it. `ownSide` is the side this entry may edit (null when read-only).
 * `otherSide` holds what this entry calls the other end (read-only here).
 * `editable` is false for a group relation with no inherited end. Missing on older payloads.
 */
export interface RelationEnds {
  relation: Relation
  ownSide: 'source' | 'target' | null
  otherSide: 'source' | 'target' | null
  editable?: boolean
}

/** Alias an entry derives from a relation. Its key is `<head>:<otherHandle>`. */
export interface DerivedAlias {
  key: string
  relationId: string
  side: 'source' | 'target'
  otherEntryId: string
  otherHandle: string
  head: string
  values: AliasValue[]
  /** Ids of `values`, in the same order. A stored alias token refers to one of these. */
  valueIds: string[]
  /** False when a relation it comes from has its aliases off. New links leave these out. */
  aliasesEnabled: boolean
}

export interface AliasOption {
  id: string
  text: string
  kind: AliasKind
}

export interface Lane {
  id: string
  name: string
  sort: number
  shape: Shape
  /** A palette token or `#rrggbb`. Null is the neutral mark lanes had before colors. */
  color: string | null
  /** `group` lanes come from the project's group and are read-only here. */
  origin: 'own' | 'group'
  /** The calendar the lane was created with. It cannot change. */
  rulesetId: string
}

export type Precision = 'year' | 'month' | 'day' | 'hour'

export interface EventDate {
  year: number
  month: number | null
  day: number | null
  hour: number | null
}

export interface Event {
  id: string
  title: string
  laneId: string | null
  rulesetId: string | null
  start: EventDate | null
  end: EventDate | null
  precision: Precision | null
  locationEntryId: string | null
  sceneId: string | null
  description: string | null
  image: string | null
  participants: string[]
  createdAt: number
  updatedAt: number
}

/** The fields the timeline writes. Update keeps participants, place and description; create leaves them empty. */
export interface EventInput {
  title: string
  laneId: string | null
  /** Required on create. Null on update keeps a stored event on Gregorian. */
  rulesetId?: string | null
  start: EventDate | null
  end: EventDate | null
  precision: Precision | null
}

/** An event after an own write. `moved` lists events the write shifted, `blocked` those it could not shift. */
export interface EventWrite extends Event {
  moved?: string[]
  blocked?: string[]
}

export type EventSide = 'start' | 'end'

export interface EventLink {
  id: string
  aEntryId: string
  aSide: EventSide
  bEntryId: string
  bSide: EventSide
}

export type EventSource = 'own' | 'group' | 'overridden'

export interface EffectiveEvent {
  event: Event
  source: EventSource
  overriddenFields: string[]
}

export async function listRelationsForEntry(entryId: string): Promise<Relation[]> {
  return call<Relation[]>('relations_for_entry', { entryId })
}

export async function createRelation(
  sourceEntryId: string,
  targetEntryId: string,
  kind: string,
  bidirectional = false,
): Promise<Relation> {
  return recordSaved(call<Relation>('relation_create', { sourceEntryId, targetEntryId, kind, bidirectional }))
}

export async function setRelationBidirectional(id: string, bidirectional: boolean): Promise<Relation> {
  return recordSaved(call<Relation>('relation_set_bidirectional', { id, bidirectional }))
}

/** Only the end that holds the aliases may switch them. `entryId` names that end. */
export async function setRelationAliasesEnabled(entryId: string, id: string, enabled: boolean): Promise<Relation> {
  return recordSaved(call<Relation>('relation_set_aliases_enabled', { entryId, relationId: id, enabled }))
}

export async function updateRelationKind(id: string, kind: string): Promise<Relation> {
  return recordSaved(call<Relation>('relation_update_kind', { id, kind }))
}

export async function deleteRelation(id: string): Promise<void> {
  return recordSaved(call<void>('relation_delete', { id }))
}

export async function addRelationAlias(
  relationId: string,
  text: string,
  side: 'source' | 'target' = 'source',
): Promise<RelationAlias> {
  return recordSaved(call<RelationAlias>('relation_alias_add', { relationId, text, side }))
}

export async function renameRelationAlias(id: string, text: string): Promise<RelationAlias> {
  return recordSaved(call<RelationAlias>('relation_alias_rename', { id, text }))
}

export async function deleteRelationAlias(id: string): Promise<void> {
  return recordSaved(call<void>('relation_alias_delete', { id }))
}

export async function listRelationAliases(relationId: string): Promise<RelationAlias[]> {
  return call<RelationAlias[]>('relation_aliases_list', { relationId })
}

export async function listAliasOptions(entryId: string): Promise<AliasOption[]> {
  return call<AliasOption[]>('alias_options', { entryId })
}

export async function listDerivedAliases(entryId: string): Promise<DerivedAlias[]> {
  return call<DerivedAlias[]>('entry_derived_aliases', { entryId })
}

/** The one name an entry calls another by, across every relation between them (共同別名). */
export interface SharedAlias {
  otherEntryId: string
  text: string
  /** `group` when the value comes from the group and this project sets none of its own. */
  origin: 'own' | 'group'
}

export async function listSharedAliases(entryId: string): Promise<SharedAlias[]> {
  return call<SharedAlias[]>('shared_aliases_list', { entryId })
}

/** Blank text removes this file's value. Resolves to the value now in effect. */
export async function setSharedAlias(entryId: string, otherEntryId: string, text: string): Promise<string | null> {
  return recordSaved(call<string | null>('shared_alias_set', { entryId, otherEntryId, text }))
}

export async function listRelationKinds(): Promise<string[]> {
  return call<string[]>('relation_kinds_list')
}

export async function listRelationEnds(entryId: string): Promise<RelationEnds[]> {
  return call<RelationEnds[]>('relation_ends_for_entry', { entryId })
}

/** Marks a group entry inherited so its group relations and aliases become editable. */
export async function inheritEntryRelations(entryId: string): Promise<boolean> {
  return call<boolean>('entry_relations_inherit', { entryId })
}

/** Drops the entry's relation overlay. Project-added aliases on its values are removed. */
export async function restoreEntryRelations(entryId: string): Promise<boolean> {
  return call<boolean>('entry_relations_restore', { entryId })
}

/** How many project relations a restore would remove. */
export async function previewRestoreEntryRelations(entryId: string): Promise<number> {
  return call<number>('entry_relations_restore_preview', { entryId })
}

export async function isEntryRelationsInherited(entryId: string): Promise<boolean> {
  return call<boolean>('entry_relations_inherited', { entryId })
}

export async function createEvent(input: EventInput): Promise<Event> {
  return recordSaved(call<Event>('event_create', { input }))
}

export async function updateEvent(id: string, input: EventInput): Promise<EventWrite> {
  return recordSaved(call<EventWrite>('event_update', { id, input }))
}

export async function listEventLinks(): Promise<EventLink[]> {
  return call<EventLink[]>('event_link_list')
}

export async function createEventLink(
  aEntryId: string,
  aSide: EventSide,
  bEntryId: string,
  bSide: EventSide,
): Promise<EventLink> {
  return recordSaved(call<EventLink>('event_link_create', { aEntryId, aSide, bEntryId, bSide }))
}

export async function deleteEventLink(id: string): Promise<void> {
  return recordSaved(call<void>('event_link_delete', { id }))
}

export async function deleteEvent(id: string): Promise<void> {
  return recordSaved(call<void>('event_delete', { id }))
}

export async function getEvent(id: string): Promise<EffectiveEvent> {
  return call<EffectiveEvent>('event_get', { id })
}

export async function listEvents(laneId: string | null): Promise<EffectiveEvent[]> {
  return call<EffectiveEvent[]>('events_list', { laneId })
}

export async function listUnscheduledEvents(): Promise<EffectiveEvent[]> {
  return call<EffectiveEvent[]>('events_unscheduled')
}

export async function listLanes(): Promise<Lane[]> {
  return call<Lane[]>('lanes_list')
}

export async function createLane(name: string, shape: Shape, color: string | null, rulesetId: string): Promise<Lane> {
  return recordSaved(call<Lane>('lane_create', { name, shape, color, rulesetId }))
}

export async function updateLane(id: string, name: string, shape: Shape, color: string | null, rulesetId: string): Promise<Lane> {
  return recordSaved(call<Lane>('lane_update', { id, name, shape, color, rulesetId }))
}

export async function deleteLane(id: string): Promise<void> {
  return recordSaved(call<void>('lane_delete', { id }))
}

export async function reorderLanes(ids: string[]): Promise<void> {
  return recordSaved(call<void>('lanes_reorder', { ids }))
}

/** Sets and clears overrides of one inherited event in one backend write. The backend checks the result once. */
export async function applyEventOverrides(
  eventId: string,
  set: Record<string, unknown>,
  clear: string[],
): Promise<void> {
  return recordSaved(call<void>('event_overrides_apply', { eventId, set, clear }))
}
