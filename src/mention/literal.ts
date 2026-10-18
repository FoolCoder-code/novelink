import { CLOSE, OPEN } from '@/db/mentionToken'
import { refKey, type Anchor, type AnchoredText } from './anchors'

export interface LiteralAlias {
  head: string
  other: string
  /** One-based position of the value within its key. */
  idx: number
}

/** Literal text of a mention. The index is always written, so the text names one alias value. */
export function literalOf(handle: string, alias?: LiteralAlias): string {
  return alias ? `@${handle}:${alias.head}:${alias.other}:${alias.idx}` : `@${handle}`
}

/** The text between anchors. There is one more run than there are anchors. */
export function gapsOf(model: AnchoredText): string[] {
  const runs: string[] = []
  let cursor = 0
  for (const a of model.anchors) {
    runs.push(model.display.slice(cursor, a.start))
    cursor = a.start + a.length
  }
  runs.push(model.display.slice(cursor))
  return runs
}

/** Stored text from runs and the anchors between them. Runs are kept as given, so converted tokens survive. */
export function storedOf(runs: readonly string[], anchors: readonly Anchor[]): string {
  return runs.map((run, i) => (i < anchors.length ? run + OPEN + refKey(anchors[i].ref) + CLOSE : run)).join('')
}
