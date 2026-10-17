import type { MentionError } from '../db/mention'
import { call } from './ipc'

export type MentionKind = { type: 'name' } | { type: 'aliasValue'; key: string; idx: number }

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

/** A stored token's target. `idx` is one-based and needs `relationId`. */
export interface IdRef {
  entryId: string
  relationId?: string
  idx?: number
}

export type IdStatus = 'ok' | 'entryMissing' | 'aliasMissing'

export interface IdResolution {
  status: IdStatus
  displayText: string | null
  handle: string | null
  name: string | null
  typeId: string | null
  entryId: string
}

/** One result per ref, in the same order. Visibility is the project plus its attached group. */
export function resolveMentionIds(refs: IdRef[]): Promise<IdResolution[]> {
  return call<IdResolution[]>('mention_resolve_ids', { refs })
}

/** Each text with its resolvable legacy `@handle` literals replaced by tokens, in order. */
export function convertLiteralMentions(texts: string[]): Promise<string[]> {
  return call<string[]>('mention_convert_literals', { texts })
}
