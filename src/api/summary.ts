import { call } from './ipc'
import type { EntrySource } from './world'

export interface ListValue {
  slotId: string
  valueJson: string
}

export interface EntrySummary {
  id: string
  typeId: string
  handle: string
  /** True when this project entry shares its handle with a group entry. */
  handleConflict: boolean
  source: EntrySource
  name: string
  listValues: ListValue[]
  mentionCount: number
  createdAt: number
  updatedAt: number
}

export interface TypeCount {
  typeId: string
  /** Own plus group entries. */
  count: number
  /** Group entries only. Zero when the group is not available. */
  inherited: number
}

export interface EntryName {
  id: string
  name: string
  handle: string
  typeId: string
  source: EntrySource
}

/** `typeId: null` lists the entries of every type. */
export function listEntrySummaries(typeId: string | null): Promise<EntrySummary[]> {
  return call<EntrySummary[]>('entries_summary', { typeId })
}

export function getTypeCounts(): Promise<TypeCount[]> {
  return call<TypeCount[]>('type_counts')
}

export function getEntryNames(ids: string[]): Promise<EntryName[]> {
  return call<EntryName[]>('entry_names', { ids })
}

export interface OverviewAttention {
  /** Own entries with no relation at either end. */
  isolatedEntries: EntryName[]
  /** Own character entries that no event lists as a participant. */
  charactersOutsideEvents: EntryName[]
}

export function countRelations(): Promise<number> {
  return call<number>('relation_count')
}

export function getOverviewAttention(): Promise<OverviewAttention> {
  return call<OverviewAttention>('overview_attention')
}
