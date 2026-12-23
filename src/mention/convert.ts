import { convertLiteralMentions, resolveMentionIds } from '@/api/mention'
import { CLOSE, OPEN } from '@/db/mentionToken'
import type { SlotKind } from '@/api/world'
import { refKey, storedParts, type MentionRef, type ResolvedMap } from './anchors'

/** Text that may hold a literal: a legacy `@`, or a braced opener. Only these runs go to the backend. */
export const LITERAL_START = /@|[{｛]{2}/

/**
 * Stored text with every literal that names something turned into its token. The editor does this when it is left. A save
 * does it too, because a save can come first: by a key, or by a page that closes.
 */
export async function convertStored(stored: string): Promise<string> {
  const parts = storedParts(stored)
  const runs = parts.flatMap((part) => ('text' in part ? [part.text] : []))
  if (!runs.some((run) => LITERAL_START.test(run))) return stored
  const converted = await convertLiteralMentions(runs)
  let next = 0
  return parts.map((part) => ('text' in part ? converted[next++]! : OPEN + refKey(part.ref) + CLOSE)).join('')
}

/** The same for the stored value of a field. Only a long text holds mentions. */
export async function convertValue(kind: SlotKind, valueJson: string): Promise<string> {
  return kind === 'LONG_TEXT' && LITERAL_START.test(valueJson) ? JSON.stringify(await convertStored(JSON.parse(valueJson) as string)) : valueJson
}

/** What each reference shows now, by its key. */
export async function resolveRefs(refs: MentionRef[]): Promise<ResolvedMap> {
  if (refs.length === 0) return {}
  const results = await resolveMentionIds(refs)
  return Object.fromEntries(
    refs.map((ref, i) => {
      const r = results[i]!
      return [refKey(ref), { status: r.status, displayText: r.displayText ?? '', handle: r.handle ?? '', name: r.name ?? '', typeId: r.typeId ?? '', entryId: r.entryId }]
    }),
  )
}
