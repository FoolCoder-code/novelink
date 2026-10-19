import { call } from './ipc'
import { recordSaved } from '@/stores/saveStamp'
import type { EffectiveAlias, EffectiveEntry, EffectiveValue, Slot, SlotKind } from './world'

export interface ValueChange {
  slotId: string
  /** `null` clears the value, which reverts it to the group value. */
  valueJson: string | null
}

export interface AliasDraft {
  id: string | null
  text: string
  /** Optional short key used to pick this name in a mention. */
  key?: string | null
  isPrimary: boolean
}

export interface EntryChanges {
  values: ValueChange[]
  /** `null` or absent leaves the handle unchanged. */
  handle?: string | null
  /** `null` leaves the aliases unchanged. Only the primary alias (with its id) is written. */
  aliases: AliasDraft[] | null
}

export interface EntrySaved {
  entry: EffectiveEntry
  values: EffectiveValue[]
  aliases: EffectiveAlias[]
  /** Event ids that a `when` change moved, and ids it could not move. Empty for other entries. */
  moved?: string[]
  blocked?: string[]
}

export interface SlotDraft {
  id: string | null
  name: string
  kind: SlotKind
  required: boolean
  showInList: boolean
  optionsJson: string | null
}

export function saveEntry(entryId: string, changes: EntryChanges): Promise<EntrySaved> {
  return recordSaved(call<EntrySaved>('entry_save', { entryId, changes }))
}

export function saveSlots(typeId: string, slots: SlotDraft[]): Promise<Slot[]> {
  return recordSaved(call<Slot[]>('slots_save', { typeId, slots }))
}
