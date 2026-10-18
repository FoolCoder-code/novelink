import { call } from './ipc'
import { labelNow } from '@/i18n/label'
import { recordSaved } from '@/stores/saveStamp'
import { useToastStore } from '@/stores/toast'
import { getSetting } from './registry'

export type SlotKind =
  | 'TEXT'
  | 'LONG_TEXT'
  | 'NUMBER'
  | 'DATE'
  | 'SELECT'
  | 'MULTI_SELECT'
  | 'TAGS'
  | 'RELATION'
  | 'LIST'
  | 'TABLE'
  | 'IMAGE'
  | 'DATE_RANGE'

export type TypeSource = 'own' | 'group'

export interface EntryType {
  id: string
  name: string
  color: string
  shape: string
  sort: number
  /** Set on the built-in system types, such as the event type. Their names and looks can still change. */
  systemKey: string | null
  /** System types cannot be deleted. */
  undeletable: boolean
}

export interface EffectiveType {
  entryType: EntryType
  source: TypeSource
}

/** `group` slots are read-only in a project. `project` slots are the project's own on a group type. */
export type SlotOrigin = 'own' | 'group' | 'overridden' | 'project'

export interface Slot {
  id: string
  typeId: string
  name: string
  kind: SlotKind
  required: boolean
  showInList: boolean
  optionsJson: string | null
  sort: number
  systemKey: string | null
  /** System slots cannot be deleted, and their kind is fixed. */
  system: boolean
  /** Set on `listSlots` results only. */
  origin?: SlotOrigin
}

export function listTypes(): Promise<EffectiveType[]> {
  return call<EffectiveType[]>('types_list')
}

export interface MissingTypeEntry {
  entryId: string
  name: string
  typeId: string
}

/** Project entries whose type is in neither the project nor its group. Empty in a group window. */
export interface TypeHealth {
  /** At most 50 entries. */
  missingTypeEntries: MissingTypeEntry[]
  /** Every such entry, including those past the list cap. */
  total: number
}

export function getTypeHealth(): Promise<TypeHealth> {
  return call<TypeHealth>('type_health')
}

export function createType(name: string, color: string, shape: string): Promise<EntryType> {
  return recordSaved(call<EntryType>('type_create', { name, color, shape }))
}

export function updateType(id: string, name: string, color: string, shape: string): Promise<EntryType> {
  return recordSaved(call<EntryType>('type_update', { id, name, color, shape }))
}

export function deleteType(id: string): Promise<void> {
  return recordSaved(call<void>('type_delete', { id }))
}

export function reorderTypes(ids: string[]): Promise<void> {
  return recordSaved(call<void>('types_reorder', { ids }))
}

export function seedBuiltinTypes(): Promise<void> {
  return recordSaved(call<void>('types_seed_builtin'))
}

export function listSlots(typeId: string): Promise<Slot[]> {
  return call<Slot[]>('slots_list', { typeId })
}

export function createSlot(
  typeId: string,
  name: string,
  kind: SlotKind,
  required: boolean,
  showInList: boolean,
  optionsJson: string | null,
): Promise<Slot> {
  return recordSaved(call<Slot>('slot_create', { typeId, name, kind, required, showInList, optionsJson }))
}

export function updateSlot(
  id: string,
  name: string,
  required: boolean,
  showInList: boolean,
  optionsJson: string | null,
): Promise<Slot> {
  return recordSaved(call<Slot>('slot_update', { id, name, required, showInList, optionsJson }))
}

export function deleteSlot(id: string): Promise<void> {
  return recordSaved(call<void>('slot_delete', { id }))
}

export function reorderSlots(typeId: string, ids: string[]): Promise<void> {
  return recordSaved(call<void>('slots_reorder', { typeId, ids }))
}

export function createProjectSlot(
  groupTypeId: string,
  name: string,
  kind: SlotKind,
  required: boolean,
  showInList: boolean,
  optionsJson: string | null,
): Promise<Slot> {
  return recordSaved(call<Slot>('project_slot_create', { groupTypeId, name, kind, required, showInList, optionsJson }))
}

export function updateProjectSlot(
  id: string,
  name: string,
  required: boolean,
  showInList: boolean,
  optionsJson: string | null,
): Promise<Slot> {
  return recordSaved(call<Slot>('project_slot_update', { id, name, required, showInList, optionsJson }))
}

export function deleteProjectSlot(id: string): Promise<void> {
  return recordSaved(call<void>('project_slot_delete', { id }))
}

export function reorderProjectSlots(groupTypeId: string, ids: string[]): Promise<void> {
  return recordSaved(call<void>('project_slots_reorder', { groupTypeId, ids }))
}

/** Replaces a group slot's properties in this project. The kind is the group's and cannot change. */
export function setProjectSlotOverride(
  groupSlotId: string,
  name: string,
  required: boolean,
  showInList: boolean,
  optionsJson: string | null,
): Promise<Slot> {
  return recordSaved(call<Slot>('project_slot_override_set', { groupSlotId, name, required, showInList, optionsJson }))
}

/** Reverts a group slot to the group's definition. Values are kept. */
export function clearProjectSlotOverride(groupSlotId: string): Promise<Slot> {
  return recordSaved(call<Slot>('project_slot_override_clear', { groupSlotId }))
}

export type EntrySource = 'own' | 'group' | 'overridden'

export type ValueSource = 'own' | 'group' | 'override' | 'project'

export interface EffectiveEntry {
  id: string
  typeId: string
  handle: string
  name: string
  handleSync: boolean
  source: EntrySource
  createdAt: number
  updatedAt: number
}

export interface NameResult {
  entry: EffectiveEntry
  warning: string | null
}

export interface EffectiveValue {
  slotId: string
  valueJson: string
  source: ValueSource
}

export function listEntries(typeId: string | null): Promise<EffectiveEntry[]> {
  return call<EffectiveEntry[]>('entries_list', { typeId })
}

export function getEntry(id: string): Promise<EffectiveEntry> {
  return call<EffectiveEntry>('entry_get', { id })
}

/** Reads the saved default. Missing or unreadable means off, as Rust creates entries unsynced. */
async function handleSyncByDefault(): Promise<boolean> {
  try {
    return JSON.parse((await getSetting('handleSyncByDefault')) ?? 'false') === true
  } catch {
    return false
  }
}

export async function createEntry(typeId: string, primaryAlias: string | null): Promise<EffectiveEntry> {
  const syncByDefault = await handleSyncByDefault()
  const entry = await recordSaved(call<EffectiveEntry>('entry_create', { typeId, primaryAlias }))
  if (!syncByDefault) return entry
  try {
    return (await setEntryHandleSync(entry.id, true)).entry
  } catch {
    useToastStore().push(labelNow('已建立條目，但無法開啟代號同步', 'Entry created, but handle sync could not be enabled'))
    return entry
  }
}

export function deleteEntry(id: string): Promise<void> {
  return recordSaved(call<void>('entry_delete', { id }))
}

export type MoveDirection = 'toGroup' | 'toProject'

export interface EntryMovePreview {
  entryId: string
  direction: MoveDirection
  values: number
  aliases: number
  relationsMoved: number
  relationsToGroupEntries: number
  relationsKept: number
  groupEventLinks: number
  affectsGroupRelations: boolean
  blockedReason: string | null
}

export function previewEntryMove(id: string): Promise<EntryMovePreview> {
  return call<EntryMovePreview>('entry_move_preview', { id })
}

export function moveEntryToGroup(id: string): Promise<EffectiveEntry> {
  return recordSaved(call<EffectiveEntry>('entry_move_to_group', { id }))
}

/** Rejects with code `confirmRequired` when the preview changes group relations or events and `confirm` is false. */
export function moveEntryToProject(id: string, confirm: boolean): Promise<EffectiveEntry> {
  return recordSaved(call<EffectiveEntry>('entry_move_to_project', { id, confirm }))
}

export function listEntryValues(entryId: string): Promise<EffectiveValue[]> {
  return call<EffectiveValue[]>('entry_values', { entryId })
}

export function setEntryValue(entryId: string, slotId: string, valueJson: string): Promise<void> {
  return recordSaved(call<void>('entry_value_set', { entryId, slotId, valueJson }))
}

export function clearEntryValue(entryId: string, slotId: string): Promise<void> {
  return recordSaved(call<void>('entry_value_clear', { entryId, slotId }))
}

export function listEntryOverrides(entryId: string): Promise<string[]> {
  return call<string[]>('entry_overrides', { entryId })
}

export type AliasOrigin = 'own' | 'group' | 'project'

export interface EffectiveAlias {
  id: string
  text: string
  key: string | null
  isPrimary: boolean
  origin: AliasOrigin
}

export function listEntryAliases(entryId: string): Promise<EffectiveAlias[]> {
  return call<EffectiveAlias[]>('entry_aliases', { entryId })
}

export function setEntryHandle(entryId: string, handle: string): Promise<EffectiveEntry> {
  return recordSaved(call<EffectiveEntry>('entry_handle_set', { entryId, handle }))
}

export function setEntryName(entryId: string, name: string): Promise<NameResult> {
  return recordSaved(call<NameResult>('entry_name_set', { entryId, name }))
}

/** Project-side name for a group entry. The handle stays the group's. */
export function setEntryNameOverride(entryId: string, name: string): Promise<EffectiveEntry> {
  return recordSaved(call<EffectiveEntry>('entry_name_override_set', { entryId, name }))
}

/** Drops the project-side name, so the group's name applies again. */
export function clearEntryNameOverride(entryId: string): Promise<EffectiveEntry> {
  return recordSaved(call<EffectiveEntry>('entry_name_override_clear', { entryId }))
}

export function setEntryHandleSync(entryId: string, sync: boolean): Promise<NameResult> {
  return recordSaved(call<NameResult>('entry_handle_sync_set', { entryId, sync }))
}
