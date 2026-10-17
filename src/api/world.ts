import { call } from './ipc'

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

export type TypeSource = 'own' | 'group'

export interface EntryType {
  id: string
  name: string
  color: string
  shape: string
  sort: number
}

export interface EffectiveType {
  entryType: EntryType
  source: TypeSource
}

export interface Slot {
  id: string
  typeId: string
  name: string
  kind: SlotKind
  required: boolean
  showInList: boolean
  optionsJson: string | null
  sort: number
}

export function listTypes(): Promise<EffectiveType[]> {
  return call<EffectiveType[]>('types_list')
}

export function createType(name: string, color: string, shape: string): Promise<EntryType> {
  return call<EntryType>('type_create', { name, color, shape })
}

export function updateType(id: string, name: string, color: string, shape: string): Promise<EntryType> {
  return call<EntryType>('type_update', { id, name, color, shape })
}

export function deleteType(id: string): Promise<void> {
  return call<void>('type_delete', { id })
}

export function reorderTypes(ids: string[]): Promise<void> {
  return call<void>('types_reorder', { ids })
}

export function seedBuiltinTypes(): Promise<void> {
  return call<void>('types_seed_builtin')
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
  return call<Slot>('slot_create', { typeId, name, kind, required, showInList, optionsJson })
}

export function updateSlot(
  id: string,
  name: string,
  required: boolean,
  showInList: boolean,
  optionsJson: string | null,
): Promise<Slot> {
  return call<Slot>('slot_update', { id, name, required, showInList, optionsJson })
}

export function deleteSlot(id: string): Promise<void> {
  return call<void>('slot_delete', { id })
}

export function reorderSlots(typeId: string, ids: string[]): Promise<void> {
  return call<void>('slots_reorder', { typeId, ids })
}

export type EntrySource = 'own' | 'group' | 'overridden'

export type ValueSource = 'own' | 'group' | 'override'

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

export function createEntry(typeId: string, primaryAlias: string | null): Promise<EffectiveEntry> {
  return call<EffectiveEntry>('entry_create', { typeId, primaryAlias })
}

export function deleteEntry(id: string): Promise<void> {
  return call<void>('entry_delete', { id })
}

export function listEntryValues(entryId: string): Promise<EffectiveValue[]> {
  return call<EffectiveValue[]>('entry_values', { entryId })
}

export function setEntryValue(entryId: string, slotId: string, valueJson: string): Promise<void> {
  return call<void>('entry_value_set', { entryId, slotId, valueJson })
}

export function clearEntryValue(entryId: string, slotId: string): Promise<void> {
  return call<void>('entry_value_clear', { entryId, slotId })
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

export function addEntryAlias(entryId: string, text: string): Promise<EffectiveAlias> {
  return call<EffectiveAlias>('entry_alias_add', { entryId, text })
}

export function renameEntryAlias(aliasId: string, text: string): Promise<void> {
  return call<void>('entry_alias_rename', { aliasId, text })
}

export function setPrimaryEntryAlias(aliasId: string): Promise<void> {
  return call<void>('entry_alias_set_primary', { aliasId })
}

export function removeEntryAlias(aliasId: string): Promise<void> {
  return call<void>('entry_alias_remove', { aliasId })
}

export function setEntryHandle(entryId: string, handle: string): Promise<EffectiveEntry> {
  return call<EffectiveEntry>('entry_handle_set', { entryId, handle })
}

export function setEntryName(entryId: string, name: string): Promise<NameResult> {
  return call<NameResult>('entry_name_set', { entryId, name })
}

export function setEntryHandleSync(entryId: string, sync: boolean): Promise<NameResult> {
  return call<NameResult>('entry_handle_sync_set', { entryId, sync })
}
