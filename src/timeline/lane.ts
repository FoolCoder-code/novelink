import type { Lane } from '@/api/timeline'
import type { Shape } from '@/db/entityVisual'

/** Lanes with no color draw in the muted ink, as they did before lanes had colors. */
export const NEUTRAL_LANE_COLOR = 'var(--ink-muted)'

export interface LaneMark {
  /** A group lane with no color keeps the folder outline. */
  folder: boolean
  shape: Shape
  color: string
}

/** What a marker needs from a lane. `none` is the pseudo lane of unlaned events. */
export type LaneAppearance = Pick<Lane, 'shape' | 'color'> & { origin: Lane['origin'] | 'none' }

export function laneMark(lane: LaneAppearance): LaneMark {
  return {
    folder: lane.origin === 'group' && lane.color === null,
    shape: lane.shape,
    color: lane.color ?? NEUTRAL_LANE_COLOR,
  }
}

/** Names compare trimmed, NFC-normalised and case-folded, the same rule the backend applies. */
export function laneNameKey(name: string): string {
  return name.trim().normalize('NFC').toLowerCase()
}

/** Whether `name` matches another lane's name. `exceptId` is the lane being renamed, which may keep its own name. */
export function isLaneNameTaken(name: string, lanes: Lane[], exceptId: string | null = null): boolean {
  const key = laneNameKey(name)
  return lanes.some((lane) => lane.id !== exceptId && laneNameKey(lane.name) === key)
}
