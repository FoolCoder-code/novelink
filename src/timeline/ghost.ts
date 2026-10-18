import type { EffectiveEvent, Lane } from '@/api/timeline'
import { draftIssue, toInput, type EventDraft } from './draft'
import { buildLayout } from './layout'
import type { Scale } from './scale'

export interface GhostSpan {
  laneId: string
  /** Px from the visible left edge of the viewport. Matches the real chips' placement. */
  left: number
  width: number
  kind: 'point' | 'range'
  /** Which edge the ghost lies beyond, or null when any part of it is in view. */
  outside: 'left' | 'right' | null
}

const DRAFT_ID = '__draft__'
const PLACEHOLDER_TITLE = '新事件'

/**
 * Where the form's draft would draw on the rails. A draft without a valid schedule draws nothing. An unset lane
 * falls back to the first lane. `windowStart` and `viewYears` describe the visible axis window.
 */
export function ghostSpan(
  draft: EventDraft,
  lanes: Lane[],
  scale: Scale,
  zoom: number,
  windowStart: number,
  viewYears: number,
): GhostSpan | null {
  if (draft.start.year === null) return null
  const lane = lanes.find((candidate) => candidate.id === draft.laneId) ?? lanes[0]
  if (!lane) return null
  const title = draft.title.trim() || PLACEHOLDER_TITLE
  if (draftIssue({ ...draft, title }) !== null) return null

  const input = toInput({ ...draft, title })
  const ghost: EffectiveEvent = {
    event: { ...input, id: DRAFT_ID, laneId: lane.id, createdAt: 0, updatedAt: 0 },
    source: 'own',
    overriddenFields: [],
  }
  const layout = buildLayout([ghost], [lane], scale, zoom, { start: windowStart, years: viewYears })
  const item = layout.lanes[0].items[0]
  const px = layout.pxPerYear
  const left = item.x - (windowStart - layout.from) * px
  const viewWidth = viewYears * px

  return {
    laneId: lane.id,
    left,
    width: item.width,
    kind: input.end ? 'range' : 'point',
    outside: outsideOf(left, item.width, viewWidth),
  }
}

/** A viewport with no width yet has no edges, so nothing counts as outside. */
function outsideOf(left: number, width: number, viewWidth: number): GhostSpan['outside'] {
  if (viewWidth <= 0) return null
  if (left + width <= 0) return 'left'
  if (left >= viewWidth) return 'right'
  return null
}
