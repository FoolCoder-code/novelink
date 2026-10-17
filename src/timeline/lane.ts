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
