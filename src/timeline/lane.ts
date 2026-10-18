import type { Lane } from '@/api/timeline'

export type LaneShape = 'dot' | 'folder'

export interface LaneMark {
  shape: LaneShape
  token: string
}

/** Lanes carry no entity type, so every own lane gets the same neutral dot. Shapes only encode entity types. */
const OWN_MARK: LaneMark = { shape: 'dot', token: 'var(--ink-muted)' }

const GROUP_MARK: LaneMark = { shape: 'folder', token: 'var(--ink-muted)' }

export function laneMark(origin: 'own' | 'group'): LaneMark {
  return origin === 'group' ? GROUP_MARK : OWN_MARK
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
