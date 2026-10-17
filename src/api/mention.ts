import type { MentionError } from '../db/mention'
import type { MentionRef, ResolvedMention } from '../mention/anchors'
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

/** One result per ref, in the same order. Read-only. */
export function resolveMentionIds(refs: MentionRef[]): Promise<ResolvedMention[]> {
  return call<ResolvedMention[]>('mention_resolve_ids', { refs })
}

/** Converts resolvable literal `@handle` text into stored tokens. The upgrade pass uses it, not the editor. */
export function convertLiteralMentions(texts: string[]): Promise<string[]> {
  return call<string[]>('mention_convert_literal_mentions', { texts })
}
