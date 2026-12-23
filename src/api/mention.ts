import type { MentionError } from '../db/mention'
import { call } from './ipc'

export type MentionKind = { type: 'name' } | { type: 'aliasValue'; key: string; idx: number } | { type: 'relationTarget' } | { type: 'relationKind' }

export type UnresolvedReason =
  | { code: 'malformed'; error: MentionError }
  | { code: 'unknownHandle' }
  | { code: 'unknownKey' }
  | { code: 'indexOutOfRange' }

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

/** A stored token's target: an entry, one alias value the entry holds, or a part of a relation it holds. */
export interface IdRef {
  entryId: string
  aliasValueId?: string
  relation?: RelationRef
}

export type IdStatus = 'ok' | 'entryMissing' | 'aliasMissing' | 'relationMissing'

export interface IdResolution {
  status: IdStatus
  displayText: string | null
  handle: string | null
  name: string | null
  typeId: string | null
  entryId: string
  /** The text that names a relation reference in the editor. Null for the other references. */
  literal: string | null
}

/** One result per ref, in the same order. Visibility is the project plus its attached group. */
export function resolveMentionIds(refs: IdRef[]): Promise<IdResolution[]> {
  return call<IdResolution[]>('mention_resolve_ids', { refs })
}

/** Each text with its resolvable legacy `@handle` literals replaced by tokens, in order. */
export function convertLiteralMentions(texts: string[]): Promise<string[]> {
  return call<string[]>('mention_convert_literals', { texts })
}
