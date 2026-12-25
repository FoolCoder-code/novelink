import type { EffectiveEvent, Lane } from '@/api/timeline'
import type { Ruleset } from '@/db/calendar'
import { draftIssue, toInput, type EventDraft } from './draft'
import { buildLayout, DEFAULT_ROW_PITCH, DEFAULT_STYLE, type LayoutStyle } from './layout'
import { GREGORIAN } from './rulesetMath'
import type { Scale } from './scale'

export interface GhostSpan {
  /** Null for the unassigned rail. */
  laneId: string | null
  /** Px from the visible left edge of the viewport. Matches the real chips' placement. */
  left: number
  width: number
  kind: 'point' | 'range'
  /** Which edge the ghost lies beyond, or null when any part of it is in view. */
  outside: 'left' | 'right' | null
  /** Px from the top of its rail to the row it would take, matching the saved event's packing. */
  rowTop: number
  /** Height of its whole rail with the draft in it, so the lane grows to fit the draft. */
  height: number
  /** Whether its name fits in its core; else it goes in a tag beside it, as a saved event's would. */
  inside: boolean
  /** Px from its left to the end of its name: its tag's end, or its card's. */
  extent: number
}

/** The id a draft's drag carries, which no saved event uses. */
export const DRAFT_ID = '__draft__'
const PLACEHOLDER_TITLE = '新事件'

/**
 * Where the form's draft would draw on the rails. A draft without a valid schedule draws nothing. The draft packs with
 * the `others` on its rail at the lane's `rowPitch`, so it takes the first row free at its time. A lane that is unset or
 * unknown is the unassigned rail. `windowStart` and `viewYears` describe the visible axis window, laid out on `ruleset`.
 */
export function ghostSpan(
  draft: EventDraft,
  lanes: Lane[],
  scale: Scale,
  zoom: number,
  windowStart: number,
  viewYears: number,
  others: EffectiveEvent[] = [],
  ruleset: Ruleset = GREGORIAN,
  rowPitch = DEFAULT_ROW_PITCH,
  style: LayoutStyle = DEFAULT_STYLE,
): GhostSpan | null {
  if (draft.start.year === null) return null
  const title = draft.title.trim() || PLACEHOLDER_TITLE
  if (draftIssue({ ...draft, title }, ruleset) !== null) return null

  const lane = lanes.find((candidate) => candidate.id === draft.laneId) ?? null
  const input = toInput({ ...draft, title }, draft.rulesetId)
  const ghost: EffectiveEvent = {
    event: {
      ...input,
      id: DRAFT_ID,
      laneId: lane?.id ?? null,
    rulesetId: input.rulesetId ?? null,
      locationEntryId: null,
      sceneId: null,
      description: null,
      image: null,
      participants: [],
      createdAt: 0,
      updatedAt: 0,
    },
    source: 'own',
    overriddenFields: [],
  }
  const layout = buildLayout(others, lanes, scale, zoom, { start: windowStart, years: viewYears }, rowPitch, ruleset, ghost, style)
  const rail = layout.lanes.find((candidate) => candidate.laneId === (lane?.id ?? null))!
  const item = rail.items.find((placed) => placed.event.event.id === DRAFT_ID)!
  const px = layout.pxPerYear
  const left = item.x - (windowStart - layout.from) * px
  const viewWidth = viewYears * px

  return {
    laneId: lane?.id ?? null,
    left,
    width: item.width,
    kind: input.end ? 'range' : 'point',
    outside: outsideOf(left, item.width, viewWidth),
    rowTop: rail.rowTops[item.row]!,
    height: rail.height,
    inside: item.inside,
    extent: item.extent,
  }
}

/** A viewport with no width yet has no edges, so nothing counts as outside. */
function outsideOf(left: number, width: number, viewWidth: number): GhostSpan['outside'] {
  if (viewWidth <= 0) return null
  if (left + width <= 0) return 'left'
  if (left >= viewWidth) return 'right'
  return null
}
