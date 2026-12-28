import type { EffectiveValue, EntryMovePreview } from '@/api/world'
import type { Shape } from '@/db/entityVisual'
import type { Event, EventDate, EventInput, Lane, Relation, RelationEnds } from '@/api/timeline'
import type { Appearance, FirstAppearance, ManuscriptNode, WordCounts } from '@/api/manuscript'
import type { EffectiveRuleset, RulesetInput } from '@/api/calendar'
import type { GraphData, GraphPosition, GraphSettingsPatch, GraphSettings } from '@/api/graph'
import { PROJECT_GENERAL_EMPTY, type ProjectGeneralPatch } from '@/api/projectGeneral'
import type { BackupPatch, BackupState } from '@/api/backup'
import { PROJECT_META_EMPTY, type ProjectMetaPatch } from '@/api/projectMeta'
import { GROUP_SETTINGS_EMPTY, type GroupSettings, type GroupSettingsPatch } from '@/api/groupSettings'
import type { EntryName, EntrySummary, OverviewAttention, TypeCount } from '@/api/summary'
import type { ScanReport, SettingEntry } from '@/api/registry'
import type { IdRef, IdResolution, Resolution } from '@/api/mention'
import type { EffectiveEntry, EntryType, Slot, TypeHealth } from '@/api/world'
import { validateDatetime, type DateTimeParts, type Ruleset } from '@/db/calendar'
import { buildSampleWorld, eventValues, sceneOrder, type SampleWorld } from './fixtures'
import { overlayOf, viewOf, withOverlayReads } from './overlay'
import { entryRelationsInherit, entryRelationsInherited, entryRelationsRestore, entryRelationsRestorePreview, relationAliasAdd, relationAliasDelete, relationAliasRename, relationDelete, relationSetAliasesEnabled } from './inherit'
import { entryNameOverrideClear, entryNameOverrideSet, eventOverridesApply } from './overrides'
import { eventLinkCreate, eventLinkDelete, eventLinkList } from './eventLinks'
import { manuscriptSetBody, snapshotCreate, snapshotDelete, snapshotGet, snapshotList, snapshotRestore } from './snapshots'

export type Args = Record<string, unknown>
export type Handler = (args: Args, world: SampleWorld) => unknown

/** Thrown as a rejection, shaped like the `IpcError` the Rust side sends. */
export interface MockIpcError {
  code: 'notFound' | 'invalid'
  message: string
}

/** Commands the harness refuses on purpose. Each reason is shown in the error. */
export const UNSUPPORTED: Record<string, string> = {
  session_create_group: 'creating folders is not simulated in the visual harness',
  session_create_project: 'creating folders is not simulated in the visual harness',
}

function arg<T>(args: Args, key: string): T {
  return args[key] as T
}

const POSITIONS_KEY = 'novelink.mock.graphPositions'

/** Like the real database, saved positions outlive a reload. They override the sample layout per entry. */
function readSavedPositions(): GraphPosition[] {
  try {
    const raw = localStorage.getItem(POSITIONS_KEY)
    return raw ? (JSON.parse(raw) as GraphPosition[]) : []
  } catch {
    return []
  }
}

function writeSavedPositions(positions: GraphPosition[]): void {
  try {
    localStorage.setItem(POSITIONS_KEY, JSON.stringify(positions))
  } catch {
    /* storage can be blocked: positions then last until the next reload */
  }
}

function storedPositions(sample: GraphPosition[]): GraphPosition[] {
  const saved = new Map(readSavedPositions().map((p) => [p.entryId, p]))
  return [...sample.filter((p) => !saved.has(p.entryId)), ...saved.values()]
}

function notFound(what: string): MockIpcError {
  return { code: 'notFound', message: `mock: ${what} not found in the sample world` }
}

function requireEntry(world: SampleWorld, id: string): EffectiveEntry {
  const entry = world.entries.find((candidate) => candidate.id === id)
  if (!entry) throw notFound(`entry ${id}`)
  return entry
}

function allSlots(world: SampleWorld): Slot[] {
  return Object.values(world.slotsByType).flat()
}

function requireSlot(world: SampleWorld, id: string): Slot {
  const slot = allSlots(world).find((candidate) => candidate.id === id)
  if (!slot) throw notFound(`slot ${id}`)
  return slot
}

function requireRelation(world: SampleWorld, id: string): Relation {
  const relation = world.relations.find((candidate) => candidate.id === id)
  if (!relation) throw notFound(`relation ${id}`)
  return relation
}

function requireEvent(world: SampleWorld, id: string) {
  const found = world.events.find((candidate) => candidate.event.id === id)
  if (!found) throw notFound(`event ${id}`)
  return found
}

function requireRuleset(world: SampleWorld, id: string): EffectiveRuleset {
  const ruleset = world.rulesets.find((candidate) => candidate.id === id)
  if (!ruleset) throw notFound(`ruleset ${id}`)
  return ruleset
}

function requireNode(world: SampleWorld, id: string): ManuscriptNode {
  const node = world.manuscript.find((candidate) => candidate.id === id)
  if (!node) throw notFound(`manuscript node ${id}`)
  return node
}

function rollup(world: SampleWorld, nodeId: string | null): WordCounts {
  const descendants = (parentId: string | null): ManuscriptNode[] =>
    world.manuscript.filter((node) => node.parentId === parentId)
  const sum = (parentId: string | null): WordCounts =>
    descendants(parentId).reduce<WordCounts>(
      (total, node) => {
        if (node.kind === 'scene') return { words: total.words + node.wordCount, all: total.all + node.wordCountAll }
        const inner = sum(node.id)
        return { words: total.words + inner.words, all: total.all + inner.all }
      },
      { words: 0, all: 0 },
    )
  if (nodeId === null) return sum(null)
  const node = requireNode(world, nodeId)
  if (node.kind === 'scene') return { words: node.wordCount, all: node.wordCountAll }
  return sum(node.id)
}

function titlePath(world: SampleWorld, sceneId: string): string[] {
  const titles: string[] = []
  let current: ManuscriptNode | undefined = world.manuscript.find((node) => node.id === sceneId)
  while (current) {
    titles.unshift(current.title)
    const parentId: string | null = current.parentId
    current = parentId === null ? undefined : world.manuscript.find((node) => node.id === parentId)
  }
  return titles
}

function firstAppearance(world: SampleWorld, entryId: string): FirstAppearance | null {
  for (const sceneId of sceneOrder(world.manuscript)) {
    const hit = world.mentionsByScene[sceneId]?.find((row) => row.entryId === entryId)
    if (hit) return { sceneId, path: titlePath(world, sceneId), index: hit.index }
  }
  return null
}

function relationEnds(world: SampleWorld, entryId: string): RelationEnds[] {
  return world.relations
    .filter((relation) => relation.sourceEntryId === entryId || relation.targetEntryId === entryId)
    .map((relation) => {
      const isSource = relation.sourceEntryId === entryId
      const editable = relation.origin !== 'group'
      return {
        relation,
        ownSide: editable ? (isSource ? 'source' : 'target') : null,
        otherSide: isSource ? 'target' : 'source',
        editable,
      }
    })
}

function resolveMention(world: SampleWorld, text: string): Resolution {
  const match = /^(?:@|\{\{)([^:}]+)/.exec(text.trim())
  if (!match) return { status: 'unresolved', reason: { code: 'unknownHandle' } }
  const [token, slotName] = text.trim().startsWith('{{') ? match[1]!.split(/[.．](.*)/u) : [match[1]!]
  const entry = world.entries.find((candidate) => candidate.handle === token || candidate.name === token)
  if (!entry) return { status: 'unresolved', reason: { code: 'unknownHandle' } }
  if (slotName === undefined) return { status: 'resolved', entryId: entry.id, display: entry.name, kind: { type: 'name' } }
  const slot = (world.slotsByType[entry.typeId] ?? []).find((candidate) => candidate.name === slotName)
  if (!slot) return { status: 'unresolved', reason: { code: 'unknownSlot' } }
  return { status: 'resolved', entryId: entry.id, display: slot.name, kind: { type: 'slot', slotId: slot.id } }
}

/** `entryId` is the holder for an alias ref, as in the `a:<holder>:<value>` token. */
function resolveId(world: SampleWorld, ref: IdRef): IdResolution {
  const entry = world.entries.find((candidate) => candidate.id === ref.entryId)
  const base = { entryId: ref.entryId, handle: entry?.handle ?? null, name: entry?.name ?? null, typeId: entry?.typeId ?? null, literal: null, slot: null }
  if (!entry) return { ...base, status: 'entryMissing', displayText: null }
  if (ref.slotId !== undefined) {
    const slot = (world.slotsByType[entry.typeId] ?? []).find((candidate) => candidate.id === ref.slotId)
    if (!slot) return { ...base, status: 'slotMissing', displayText: null }
    const valueJson = valuesOf(world, entry.id).find((value) => value.slotId === slot.id)?.valueJson ?? null
    const field = { name: slot.name, kind: slot.kind, optionsJson: slot.optionsJson, valueJson }
    return { ...base, status: 'ok', displayText: null, literal: `{{${entry.handle}.${slot.name}}}`, slot: field }
  }
  if (ref.relation) {
    const held = (world.derivedAliases[entry.id] ?? []).find((alias) => alias.relationId === ref.relation!.id)
    if (!held) return { ...base, status: 'relationMissing', displayText: ref.relation.part === 'target' ? entry.name : null }
    const path = `${held.otherHandle}:${held.head}:${entry.handle}`
    if (ref.relation.part === 'kind') return { ...base, status: 'ok', displayText: held.head, literal: `{{${path}:#}}` }
    return { ...base, status: 'ok', displayText: entry.name, literal: `{{${path}}}` }
  }
  if (ref.aliasValueId === undefined) return { ...base, status: 'ok', displayText: entry.name }
  const value = (world.derivedAliases[entry.id] ?? [])
    .flatMap((alias) => alias.values.map((item, index) => ({ item, id: alias.valueIds[index] })))
    .find((candidate) => candidate.id === ref.aliasValueId)
  if (!value) return { ...base, status: 'aliasMissing', displayText: null }
  return { ...base, status: 'ok', displayText: value.item.text }
}

function newEntry(typeId: string, primaryAlias: string | null): EffectiveEntry {
  const now = Date.now()
  return {
    id: 'e-new',
    typeId,
    handle: 'new-entry',
    name: primaryAlias ?? '新條目',
    handleSync: false,
    source: 'own',
    createdAt: now,
    updatedAt: now,
  }
}

function countsByType(world: SampleWorld): TypeCount[] {
  return world.types.map(({ entryType }) => {
    const own = world.entries.filter((entry) => entry.typeId === entryType.id)
    return {
      typeId: entryType.id,
      count: own.length,
      inherited: own.filter((entry) => entry.source === 'group').length,
    }
  })
}

function typeHealth(world: SampleWorld): TypeHealth {
  const known = new Set(world.types.map(({ entryType }) => entryType.id))
  const orphans = world.entries.filter((entry) => entry.source === 'own' && !known.has(entry.typeId))
  const missingTypeEntries = orphans
    .slice(0, 50)
    .map((entry) => ({ entryId: entry.id, name: entry.name, typeId: entry.typeId }))
  return { missingTypeEntries, total: orphans.length }
}

function attention(world: SampleWorld): OverviewAttention {
  const linked = new Set(world.relations.flatMap((relation) => [relation.sourceEntryId, relation.targetEntryId]))
  // Every entry an event names in its relation fields (the sample's people and place).
  const participants = new Set(world.eventEntries.flatMap((entry) => [...entry.participants, ...(entry.place ? [entry.place] : [])]))
  const toName = (entry: EffectiveEntry): EntryName => ({
    id: entry.id,
    name: entry.name,
    handle: entry.handle,
    typeId: entry.typeId,
    source: entry.source,
  })
  const characterType = world.types.find((type) => type.entryType.name === '角色')?.entryType.id
  return {
    isolatedEntries: world.entries.filter((entry) => entry.source === 'own' && !linked.has(entry.id)).map(toName),
    charactersOutsideEvents: world.entries
      .filter((entry) => entry.typeId === characterType && entry.source === 'own' && !participants.has(entry.id))
      .map(toName),
  }
}

function summaryRows(world: SampleWorld, typeId: string | null): EntrySummary[] {
  return world.summaries.filter((summary) => typeId === null || summary.typeId === typeId)
}

/** Mirrors the backend fill: empty month, day and hour take the first units, and an empty end takes the start. */
function filledSpan(input: EventInput): Pick<EventInput, 'start' | 'end'> {
  const fill = (date: EventDate): EventDate => ({ year: date.year, month: date.month ?? 1, day: date.day ?? 1, hour: date.hour ?? 0 })
  if (!input.start) return { start: null, end: input.end }
  const start = fill(input.start)
  return { start, end: input.end ? fill(input.end) : start }
}

/** The panel sets only `input`. Fields it does not send stay as `stored`, or start empty for a new event. */
function eventFromInput(id: string, input: EventInput, stored?: Event): Event {
  const now = Date.now()
  const kept = stored ?? { sceneId: null, image: null }
  return { ...kept, id, ...input, rulesetId: input.rulesetId ?? stored?.rulesetId ?? null, ...filledSpan(input), createdAt: now, updatedAt: now }
}

/** An event entry's values come from the event; any other entry's from the sample values. */
function valuesOf(world: SampleWorld, entryId: string): EffectiveValue[] {
  const event = world.eventEntries.find((candidate) => candidate.id === entryId)
  return event ? eventValues(event, world.scope) : (world.valuesByEntry[entryId] ?? [])
}

function laneFrom(id: string, name: string, sort: number, shape: Shape, color: string | null, rulesetId: string): Lane {
  return { id, name, sort, shape, color, origin: 'own', rulesetId }
}

function emptyMovePreview(entryId: string): EntryMovePreview {
  return {
    entryId,
    direction: 'toGroup',
    values: 0,
    aliases: 0,
    relationsMoved: 0,
    relationsToGroupEntries: 0,
    relationsKept: 0,
    groupEventLinks: 0,
    affectsGroupRelations: false,
    blockedReason: null,
  }
}

function slotFrom(args: Args, id: string, typeId: string, sort: number): Slot {
  return {
    id,
    typeId,
    name: arg<string>(args, 'name'),
    kind: arg<Slot['kind']>(args, 'kind') ?? 'TEXT',
    required: arg<boolean>(args, 'required') ?? false,
    showInList: arg<boolean>(args, 'showInList') ?? false,
    optionsJson: arg<string | null>(args, 'optionsJson') ?? null,
    sort,
    origin: 'own',
    systemKey: null,
    system: false,
  }
}

function rulesetFrom(id: string, input: RulesetInput): Ruleset {
  return {
    id,
    name: input.name,
    hoursPerDay: input.hoursPerDay,
    minutesPerHour: input.minutesPerHour,
    months: input.months,
    leap: 'none',
    offsetHours: input.offsetHours,
  }
}

/** The list entry the server returns for a ruleset it just wrote. */
function effectiveRulesetFrom(ruleset: Ruleset): EffectiveRuleset {
  const yearHours = ruleset.months.reduce((sum, month) => sum + month.days, 0) * ruleset.hoursPerDay
  return { ...ruleset, origin: 'project', yearHours }
}

function settingsList(world: SampleWorld): SettingEntry[] {
  return Object.entries(world.settings).map(([key, valueJson]) => ({ key, valueJson }))
}

function scanReport(world: SampleWorld): ScanReport {
  return {
    projects: world.projects.slice(0, 1).map((project) => ({ ...project, isNew: false })),
    groups: [],
    skipped: 0,
    errors: 0,
    truncated: false,
  }
}

function graphData(world: SampleWorld): GraphData {
  const events = viewOf(world).events.map(({ event, source }) => ({ event, source }))
  // The sample's people and place stand for relation fields an author added to the event type.
  const fieldsOf = new Map(world.eventEntries.map((entry) => [entry.id, entry]))
  const ties = events.flatMap(({ event }) => {
    const entry = fieldsOf.get(event.id)
    if (!entry) return []
    return [
      ...entry.participants.map((id) => ({ event, id, kind: '參與者' })),
      ...(entry.place ? [{ event, id: entry.place, kind: '地點' }] : []),
    ]
  })
  const tied = new Set(ties.map((tie) => tie.event.id))
  const eventNodes = events
    .filter(({ event }) => tied.has(event.id))
    .map(({ event, source }) => ({ id: event.id, name: event.title, handle: event.id, typeId: 't-event', source, hasImage: false }))
  return {
    version: '1',
    nodes: [...eventNodes, ...world.entries.map((entry) => ({
      id: entry.id,
      name: entry.name,
      handle: entry.handle,
      typeId: entry.typeId,
      source: entry.source,
      hasImage: entry.id === 'e-linmo',
    }))],
    edges: [...ties.map(({ event, id, kind }) => ({ id: `${event.id}:${kind}:${id}`, sourceId: event.id, targetId: id, kind, bidirectional: false, aliasesEnabled: true })), ...viewOf(world).relations.map((relation) => ({
      id: relation.id,
      sourceId: relation.sourceEntryId,
      targetId: relation.targetEntryId,
      kind: relation.kind,
      bidirectional: relation.bidirectional,
      aliasesEnabled: relation.aliasesEnabled,
    }))],
  }
}

let groupSettings: GroupSettings = {
  ...GROUP_SETTINGS_EMPTY,
  name: '灰港宇宙',
  description: '共用灰港世界觀的系列專案',
}

function mergeGraphSettings(current: GraphSettings, patch: GraphSettingsPatch): GraphSettings {
  return {
    filters: { ...current.filters, ...patch.filters },
    display: { ...current.display, ...patch.display },
    forces: { ...current.forces, ...patch.forces },
  }
}

/** The session of the sample project once it is in the group at `groupFolder`. */
const joinedSession: Handler = (args, world) => {
  const folder = arg<string>(args, 'groupFolder')
  return { ...world.session, groupStatus: 'attached', groupId: world.groups.find((g) => g.path === folder)?.id ?? null, groupFolder: folder }
}

/** Read answers come from the sample world. Writes succeed and return the value they would, without changing the sample. */
const BASE_HANDLERS: Record<string, Handler> = {
  session_info: (_args, world) => world.session,
  // Opening the other kind swaps in that kind's sample world, so the version switch lands in the right scope.
  session_open_group: (_args, world) => Object.assign(world, buildSampleWorld('group')).session,
  session_open_project: (_args, world) => Object.assign(world, buildSampleWorld('project')).session,
  session_close: () => undefined,
  registry_projects: (_args, world) => world.projects,
  registry_groups: (_args, world) => world.groups,
  registry_archive: () => undefined,
  registry_forget_project: () => undefined,
  registry_forget_group: () => undefined,
  registry_delete_group: () => undefined,
  settings_list: (_args, world) => settingsList(world),
  setting_get: (args, world) => world.settings[arg<string>(args, 'key')] ?? null,
  setting_set: () => undefined,
  setting_delete: () => undefined,
  registry_check_folder: (args, world) => {
    const folder = arg<string>(args, 'folder')
    const match = world.projects.find((project) => project.path === folder)
    if (!match) return { hasDatabase: false, kind: null, id: null, name: null }
    return { hasDatabase: true, kind: 'project', id: match.id, name: match.name }
  },
  registry_scan_folder: (_args, world) => scanReport(world),

  entry_save: (args, world) => {
    const entry = requireEntry(world, arg<string>(args, 'entryId'))
    return {
      entry,
      values: valuesOf(world, entry.id),
      aliases: world.aliasesByEntry[entry.id] ?? [],
      moved: [],
      blocked: [],
    }
  },
  // Keeps the drafts so the designer shows what it saved; a draft without an id gets a new one.
  slots_save: (args, world) => {
    const typeId = arg<string>(args, 'typeId')
    const old = world.slotsByType[typeId] ?? []
    const drafts = arg<Record<string, unknown>[]>(args, 'slots')
    world.slotsByType[typeId] = drafts.map((d, sort) => ({
      ...(old.find((s) => s.id === d.id) ?? slotFrom({}, `s-new-${typeId}-${sort}`, typeId, sort)),
      name: String(d.name),
      kind: d.kind as Slot['kind'],
      required: d.required === true,
      showInList: d.showInList === true,
      optionsJson: (d.optionsJson as string | null) ?? null,
      sort,
    }))
    return world.slotsByType[typeId]
  },

  entries_summary: (args, world) => summaryRows(world, arg<string | null>(args, 'typeId') ?? null),
  type_counts: (_args, world) => countsByType(world),
  entry_names: (args, world) => {
    const ids = arg<string[]>(args, 'ids')
    return world.entries
      .filter((entry) => ids.includes(entry.id))
      .map((entry) => ({ id: entry.id, name: entry.name, handle: entry.handle, typeId: entry.typeId, source: entry.source }))
  },
  relation_count: (_args, world) => world.relations.length,
  overview_attention: (_args, world) => attention(world),

  entry_handle_set: (args, world) => ({ ...requireEntry(world, arg<string>(args, 'entryId')), handle: arg<string>(args, 'handle') }),
  entry_name_set: (args, world) => ({
    entry: { ...requireEntry(world, arg<string>(args, 'entryId')), name: arg<string>(args, 'name') },
    warning: null,
  }),
  entry_name_override_set: entryNameOverrideSet,
  entry_name_override_clear: entryNameOverrideClear,
  entry_handle_sync_set: (args, world) => ({
    entry: { ...requireEntry(world, arg<string>(args, 'entryId')), handleSync: arg<boolean>(args, 'sync') },
    warning: null,
  }),
  entry_aliases: (args, world) => world.aliasesByEntry[arg<string>(args, 'entryId')] ?? [],
  entry_values: (args, world) => valuesOf(world, arg<string>(args, 'entryId')),
  entry_value_set: () => undefined,
  entry_value_clear: () => undefined,
  entry_overrides: (args, world) => world.overridesByEntry[arg<string>(args, 'entryId')] ?? [],
  entries_list: (args, world) => {
    const typeId = arg<string | null>(args, 'typeId') ?? null
    return world.entries.filter((entry) => typeId === null || entry.typeId === typeId)
  },
  entry_get: (args, world) => requireEntry(world, arg<string>(args, 'id')),
  entry_create: (args) => newEntry(arg<string>(args, 'typeId'), arg<string | null>(args, 'primaryAlias') ?? null),
  entry_delete: () => undefined,
  entry_move_preview: (args) => emptyMovePreview(arg<string>(args, 'id')),
  entry_move_to_group: (args, world) => requireEntry(world, arg<string>(args, 'id')),
  entry_move_to_project: (args, world) => requireEntry(world, arg<string>(args, 'id')),

  types_list: (_args, world) => world.types,
  type_health: (_args, world) => typeHealth(world),
  type_create: (args): EntryType => ({
    id: 't-new',
    name: arg<string>(args, 'name'),
    color: arg<string>(args, 'color'),
    shape: arg<string>(args, 'shape'),
    sort: 99,
    systemKey: null,
    undeletable: false,
  }),
  type_update: (args): EntryType => ({
    id: arg<string>(args, 'id'),
    name: arg<string>(args, 'name'),
    color: arg<string>(args, 'color'),
    shape: arg<string>(args, 'shape'),
    sort: 0,
    systemKey: null,
    undeletable: false,
  }),
  type_delete: () => undefined,
  types_reorder: () => undefined,
  types_seed_builtin: () => undefined,
  slots_list: (args, world) => world.slotsByType[arg<string>(args, 'typeId')] ?? [],
  slot_create: (args) => slotFrom(args, 's-new', arg<string>(args, 'typeId'), 99),
  slot_update: (args, world) => ({ ...requireSlot(world, arg<string>(args, 'id')), name: arg<string>(args, 'name') }),
  slot_delete: () => undefined,
  slots_reorder: () => undefined,
  project_slot_create: (args) => slotFrom(args, 's-new-project', arg<string>(args, 'groupTypeId'), 99),
  project_slot_update: (args, world) => ({ ...requireSlot(world, arg<string>(args, 'id')), name: arg<string>(args, 'name') }),
  project_slot_delete: () => undefined,
  project_slots_reorder: () => undefined,
  project_slot_override_set: (args, world) => ({
    ...requireSlot(world, arg<string>(args, 'groupSlotId')),
    name: arg<string>(args, 'name'),
    origin: 'overridden',
  }),
  project_slot_override_clear: (args, world) => ({ ...requireSlot(world, arg<string>(args, 'groupSlotId')), origin: 'group' }),

  relations_for_entry: (args, world) => {
    const entryId = arg<string>(args, 'entryId')
    return world.relations.filter((relation) => relation.sourceEntryId === entryId || relation.targetEntryId === entryId)
  },
  relation_create: (args): Relation => ({
    id: 'r-new',
    sourceEntryId: arg<string>(args, 'sourceEntryId'),
    targetEntryId: arg<string>(args, 'targetEntryId'),
    kind: arg<string>(args, 'kind'),
    createdAt: Date.now(),
    bidirectional: arg<boolean>(args, 'bidirectional'),
    aliasesEnabled: true,
    origin: 'own',
  }),
  relation_update_kind: (args, world) => ({ ...requireRelation(world, arg<string>(args, 'id')), kind: arg<string>(args, 'kind') }),
  relation_set_bidirectional: (args, world) => ({
    ...requireRelation(world, arg<string>(args, 'id')),
    bidirectional: arg<boolean>(args, 'bidirectional'),
  }),
  relation_set_aliases_enabled: relationSetAliasesEnabled,
  relation_delete: relationDelete,
  relation_alias_add: relationAliasAdd,
  relation_alias_rename: relationAliasRename,
  relation_alias_delete: relationAliasDelete,
  relation_aliases_list: (args, world) =>
    world.relationAliases.filter((alias) => alias.relationId === arg<string>(args, 'relationId')),
  relation_kinds_list: (_args, world) => world.relationKinds,
  relation_ends_for_entry: (args, world) => relationEnds(world, arg<string>(args, 'entryId')),
  entry_relations_inherit: entryRelationsInherit,
  entry_relations_restore: entryRelationsRestore,
  entry_relations_restore_preview: entryRelationsRestorePreview,
  entry_relations_inherited: entryRelationsInherited,
  alias_options: (args, world) => world.aliasOptions[arg<string>(args, 'entryId')] ?? [],
  entry_derived_aliases: (args, world) => world.derivedAliases[arg<string>(args, 'entryId')] ?? [],
  // shortcut: the mock keeps no shared aliases; the app reads and writes them through the backend.
  shared_aliases_list: () => [],
  shared_alias_set: (args) => arg<string>(args, 'text').trim() || null,

  event_create: (args) => {
    const input = arg<EventInput>(args, 'input')
    if (!input.rulesetId) throw { code: 'invalid', message: 'event calendar is required 事件需要曆法' } satisfies MockIpcError
    return eventFromInput('ev-new', input)
  },
  event_update: (args, world) => ({
    ...eventFromInput(arg<string>(args, 'id'), arg<EventInput>(args, 'input'), requireEvent(world, arg<string>(args, 'id')).event),
    moved: [],
    blocked: [],
  }),
  event_delete: () => undefined,
  event_get: (args, world) => requireEvent(world, arg<string>(args, 'id')),
  events_list: (args, world) => {
    const laneId = arg<string | null>(args, 'laneId') ?? null
    return world.events.filter((event) => laneId === null || event.event.laneId === laneId)
  },
  events_unscheduled: (_args, world) => world.events.filter((event) => event.event.start === null),
  lanes_list: (_args, world) => world.lanes,
  lane_create: (args) =>
    laneFrom('ln-new', arg<string>(args, 'name'), 99, arg<Shape>(args, 'shape'), arg<string | null>(args, 'color'), arg<string>(args, 'rulesetId')),
  lane_update: (args, world) => {
    const lane = world.lanes.find((candidate) => candidate.id === arg<string>(args, 'id'))
    if (!lane) throw notFound('lane')
    return {
      ...lane,
      name: arg<string>(args, 'name'),
      shape: arg<Shape>(args, 'shape'),
      color: arg<string | null>(args, 'color'),
    }
  },
  lane_delete: () => undefined,
  lanes_reorder: () => undefined,

  manuscript_set_body: manuscriptSetBody,
  manuscript_last_edits: (_args, world) => {
    const edits: Record<string, number> = {}
    for (const row of overlayOf(world).snapshots) edits[row.sceneId] = Math.max(edits[row.sceneId] ?? 0, row.createdAt)
    return edits
  },
  manuscript_word_count: (args, world) => rollup(world, arg<string>(args, 'id')),
  manuscript_book_word_count: (_args, world) => rollup(world, null),
  manuscript_word_counts: (_args, world) =>
    Object.fromEntries(world.manuscript.map((node) => [node.id, rollup(world, node.id)])),
  manuscript_tree: (_args, world) => world.manuscript,
  manuscript_children: (args, world) => {
    const parentId = arg<string | null>(args, 'parentId') ?? null
    return world.manuscript.filter((node) => node.parentId === parentId)
  },
  manuscript_node_create: (args): ManuscriptNode => ({
    id: 'n-new',
    parentId: arg<string | null>(args, 'parentId') ?? null,
    kind: arg<ManuscriptNode['kind']>(args, 'kind'),
    title: arg<string>(args, 'title'),
    bodyJson: null,
    wordCount: 0,
    wordCountAll: 0,
    sort: 99,
  }),
  manuscript_node_rename: () => undefined,
  manuscript_node_delete: () => undefined,
  manuscript_node_move: () => undefined,
  mentions_replace: () => undefined,
  snapshot_list: snapshotList,
  snapshot_get: snapshotGet,
  snapshot_create: snapshotCreate,
  snapshot_delete: snapshotDelete,
  snapshot_restore: snapshotRestore,
  scene_appearances: (args, world): Appearance[] =>
    (world.mentionsByScene[arg<string>(args, 'sceneId')] ?? []).map((row) => {
      const entry = world.entries.find((candidate) => candidate.id === row.entryId)
      return { entryId: row.entryId, count: row.count, name: entry?.name ?? null, typeId: entry?.typeId ?? null }
    }),
  scenes_mentioning: (args, world) => {
    const entryId = arg<string>(args, 'entryId')
    return sceneOrder(world.manuscript).filter((sceneId) =>
      (world.mentionsByScene[sceneId] ?? []).some((row) => row.entryId === entryId),
    )
  },
  entry_first_appearance: (args, world) => firstAppearance(world, arg<string>(args, 'entryId')),
  entries_first_appearance: (_args, world) => {
    const out: Record<string, FirstAppearance> = {}
    for (const entry of world.entries) {
      const first = firstAppearance(world, entry.id)
      if (first) out[entry.id] = first
    }
    return out
  },

  mention_resolve: (args, world) => resolveMention(world, arg<string>(args, 'text')),
  mention_resolve_many: (args, world) => arg<string[]>(args, 'texts').map((text) => resolveMention(world, text)),
  mention_resolve_ids: (args, world) => arg<IdRef[]>(args, 'refs').map((ref) => resolveId(world, ref)),
  mention_convert_literals: (args) => arg<string[]>(args, 'texts'),

  calendar_rulesets_list: (_args, world) => world.rulesets,
  calendar_ruleset_create: (args) => effectiveRulesetFrom(rulesetFrom('rs-new', arg<RulesetInput>(args, 'input'))),
  calendar_ruleset_update: (args) =>
    effectiveRulesetFrom(rulesetFrom(arg<string>(args, 'id'), arg<RulesetInput>(args, 'input'))),
  calendar_ruleset_delete: () => undefined,
  calendar_rulesets_reorder: () => undefined,
  calendar_validate: (args, world) =>
    validateDatetime(requireRuleset(world, arg<string>(args, 'rulesetId')), arg<DateTimeParts>(args, 'parts')),

  // The browser harness keeps no history. Undo is tested in Rust and in the real window.
  undo_run: () => null,
  undo_page_set: () => undefined,
  graph_data: (_args, world) => graphData(world),
  graph_positions_get: (_args, world) => storedPositions(world.graphPositions),
  graph_positions_set: (args) => {
    const saved = new Map(readSavedPositions().map((p) => [p.entryId, p]))
    for (const p of arg<GraphPosition[]>(args, 'positions')) saved.set(p.entryId, p)
    writeSavedPositions([...saved.values()])
  },
  graph_positions_clear: () => writeSavedPositions([]),
  group_settings_get: () => groupSettings,
  group_settings_set: (args) => {
    groupSettings = { ...groupSettings, ...arg<GroupSettingsPatch>(args, 'patch') }
    return groupSettings
  },
  graph_settings_get: (_args, world) => world.graphSettings,
  graph_settings_set: (args, world) => mergeGraphSettings(world.graphSettings, arg<GraphSettingsPatch>(args, 'patch')),
  project_meta_get: () => structuredClone(PROJECT_META_EMPTY),
  project_meta_set: (args) => ({ ...PROJECT_META_EMPTY, ...arg<ProjectMetaPatch>(args, 'patch') }),
  background_get: () => new ArrayBuffer(0),
  background_set: () => null,
  background_clear: () => null,
  project_general_get: () => structuredClone(PROJECT_GENERAL_EMPTY),
  project_general_set: (args) => ({ ...PROJECT_GENERAL_EMPTY, ...arg<ProjectGeneralPatch>(args, 'patch') }),
  backup_state: () => ({ ...mockBackup, backups: [...mockBackup.backups] }),
  backup_set: (args) => {
    Object.assign(mockBackup, arg<BackupPatch>(args, 'patch'))
    return { ...mockBackup, backups: [...mockBackup.backups] }
  },
  // The browser preview has no file to restore into: it only shows the list.
  backup_restore: () => ({ ...mockBackup, backups: [...mockBackup.backups] }),
  project_open_folder: () => undefined,
  project_export_entries: () => undefined,
  project_trash: () => undefined,
  project_open_elsewhere: () => false,
  project_leave_group: (_args, world) => ({ ...world.session, groupStatus: 'none', groupId: null, groupFolder: null }),
  // The sample world's types are the built-in ones, so a group seeded alike shares their names.
  project_group_preview: () => ({ types: ['角色', '地點'], calendars: [] }),
  project_join_group: joinedSession,
  project_change_group: joinedSession,
  editor_spellcheck_set: () => undefined,
}

/** Sample backups for the browser preview: an hour and a day ago. */
const mockBackup: BackupState = {
  enabled: true,
  intervalMinutes: 30,
  backups: [
    { name: 'novelink-1-a.db', createdMs: Date.now() - 3_600_000, size: 412_000, kept: false },
    { name: 'novelink-0-b.db', createdMs: Date.now() - 86_400_000, size: 398_000, kept: false },
    { name: 'novelink-group-change-0-c.db', createdMs: Date.now() - 172_800_000, size: 391_000, kept: true },
  ],
}

/** Stateful overlay on top of the base table. `event_overrides_apply` below shadows the stub in the base. */
export const HANDLERS: Record<string, Handler> = withOverlayReads({
  ...BASE_HANDLERS,
  event_overrides_apply: eventOverridesApply,
  event_link_list: eventLinkList,
  event_link_create: eventLinkCreate,
  event_link_delete: eventLinkDelete,
})
