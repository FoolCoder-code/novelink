import type { IdResolution } from '@/api/mention'
import type { DerivedAlias } from '@/api/timeline'
import { CLOSE, OPEN } from '@/db/mentionToken'
import { refKey, storedParts, type Anchor, type AnchoredText, type MentionRef, type Placeholders } from './anchors'

export interface LiteralAlias {
  head: string
  other: string
  /** One-based position of the value within its key. */
  idx: number
}

export interface Literal {
  /** Null when the reference has no literal form, for example a removed entry. */
  text: string | null
  /** Text shown in the rendered view for the reference. */
  shown: string
}

/** Braced literal of a mention. The index is always written, and the source comes first, the holder last. */
export function literalOf(handle: string, alias?: LiteralAlias): string {
  return alias ? `{{${alias.other}:${alias.head}:${handle}:${alias.idx}}}` : `{{${handle}}}`
}

/** The literal of one resolved reference, with the text its rendered view shows. Relation and field literals come from the backend. */
export function literalFor(ref: MentionRef, r: IdResolution, aliases: readonly DerivedAlias[], p: Placeholders): Literal {
  const shown = r.displayText || (r.status === 'ok' ? r.name || p.pending : p[r.status])
  if (r.status !== 'ok' || !r.handle) return { text: null, shown }
  if (ref.relation || ref.slotId !== undefined) return { text: r.literal, shown }
  if (!ref.aliasValueId) return { text: literalOf(r.handle), shown }
  const id = ref.aliasValueId
  const alias = aliases.find((a) => a.valueIds.includes(id))
  if (!alias) return { text: null, shown }
  const idx = alias.valueIds.indexOf(id) + 1
  return { text: literalOf(r.handle, { head: alias.head, other: alias.otherHandle, idx }), shown }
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

/** An anchor that a colon follows is the start of a longer literal, so it reverts to text and converts with the rest. */
export function unanchorBeforeColon(model: AnchoredText): AnchoredText {
  const anchors = model.anchors.filter((a) => !/^[:：]/.test(model.display.slice(a.start + a.length)))
  return { display: model.display, anchors }
}

/**
 * The literal form of `stored`, with each token's literal as an anchor. `shown` are the rendered anchors, whose
 * widths map `at` (a rendered offset) to the caret in the literal form.
 */
export function editModelOf(
  stored: string,
  shown: readonly Anchor[],
  literals: ReadonlyMap<string, Literal>,
  at?: number,
): { model: AnchoredText; caret?: number } {
  const anchors: Anchor[] = []
  let display = ''
  let renderedAt = 0
  let refIndex = 0
  let caret: number | undefined
  for (const part of storedParts(stored)) {
    if ('text' in part) {
      if (caret === undefined && at !== undefined && at >= renderedAt && at <= renderedAt + part.text.length) {
        caret = display.length + at - renderedAt
      }
      display += part.text
      renderedAt += part.text.length
      continue
    }
    const width = shown[refIndex++]?.length ?? 0
    const lit = literals.get(refKey(part.ref)) ?? { text: null, shown: '' }
    const text = lit.text ?? lit.shown
    if (caret === undefined && at !== undefined && at >= renderedAt && at <= renderedAt + width) {
      caret = at < renderedAt + width / 2 ? display.length : display.length + text.length
    }
    anchors.push({ start: display.length, length: text.length, ref: part.ref, missing: false })
    display += text
    renderedAt += width
  }
  return { model: { display, anchors }, caret }
}
