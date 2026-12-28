import type { MentionError } from '../db/mention'
import { call } from './ipc'
import type { SlotKind } from './world'

export type MentionKind =
  | { type: 'name' }
  | { type: 'aliasValue'; key: string; idx: number }
  | { type: 'relationTarget' }
  | { type: 'relationKind' }
  /** One of the entry's fields. `display` is the field's name. */
  | { type: 'slot'; slotId: string }

export type UnresolvedReason =
  | { code: 'malformed'; error: MentionError }
  | { code: 'unknownHandle' }
  | { code: 'unknownKey' }
  | { code: 'indexOutOfRange' }
  | { code: 'unknownSlot' }

export type Resolution =
  | { status: 'resolved'; entryId: string; display: string; kind: MentionKind }
  | { status: 'unresolved'; reason: UnresolvedReason }

export function resolveMention(text: string): Promise<Resolution> {
  return call<Resolution>('mention_resolve', { text })
}

/** One result per text, in the same order. */
export function resolveMentions(texts: string[]): Promise<Resolution[]> {
  return call<Resolution[]>('mention_resolve_many', { texts })
}

/** What a mention shows of a relation: the entry at its other end, or its own name. */
export interface RelationRef {
  id: string
  part: 'target' | 'kind'
}

/** A stored token's target: an entry, one alias value the entry holds, a part of a relation it holds, or one of its fields. */
export interface IdRef {
  entryId: string
  aliasValueId?: string
  relation?: RelationRef
  slotId?: string
}

/** `slotMissing`: the entry is there, but the field is gone from its type, or the type itself is. */
export type IdStatus = 'ok' | 'entryMissing' | 'aliasMissing' | 'relationMissing' | 'slotMissing'

/** The field of a field reference, with its effective value. */
export interface SlotValue {
  name: string
  kind: SlotKind
  optionsJson: string | null
  /** Null when the entry has no value for the field. */
  valueJson: string | null
}

export interface IdResolution {
  status: IdStatus
  displayText: string | null
  handle: string | null
  name: string | null
  typeId: string | null
  entryId: string
  /** The text that names a relation or field reference in the editor. Null for the other references. */
  literal: string | null
  slot: SlotValue | null
}

/** One result per ref, in the same order. Visibility is the project plus its attached group. */
export function resolveMentionIds(refs: IdRef[]): Promise<IdResolution[]> {
  return call<IdResolution[]>('mention_resolve_ids', { refs })
}

/** Each text with its resolvable legacy `@handle` literals replaced by tokens, in order. */
export function convertLiteralMentions(texts: string[]): Promise<string[]> {
  return call<string[]>('mention_convert_literals', { texts })
}
