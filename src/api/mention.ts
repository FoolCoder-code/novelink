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
