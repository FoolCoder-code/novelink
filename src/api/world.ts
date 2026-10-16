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
