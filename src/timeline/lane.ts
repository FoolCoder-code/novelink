export type LaneShape = 'square' | 'circle' | 'hexagon' | 'diamond' | 'folder'

export interface LaneMark {
  shape: LaneShape
  token: string
}

/** Lanes carry no entity kind yet, so own lanes cycle the design's shapes by position. */
const OWN_MARKS: LaneMark[] = [
  { shape: 'square', token: 'var(--entity-event)' },
  { shape: 'circle', token: 'var(--entity-character)' },
  { shape: 'hexagon', token: 'var(--entity-faction)' },
  { shape: 'diamond', token: 'var(--entity-location)' },
]

const GROUP_MARK: LaneMark = { shape: 'folder', token: 'var(--ink-muted)' }

export function laneMark(index: number, origin: 'own' | 'group'): LaneMark {
  if (origin === 'group') return GROUP_MARK
  return OWN_MARKS[index % OWN_MARKS.length]
}
