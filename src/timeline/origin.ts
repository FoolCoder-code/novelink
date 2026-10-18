import type { EventSource } from '@/api/timeline'

export type TimelineOrigin = 'overridden' | 'inherited' | 'project'

/** One icon at most. Overridden beats inherited, and project applies only in a project with a group attached. */
export function originOf(source: EventSource, projectScope: boolean): TimelineOrigin | null {
  if (source === 'overridden') return 'overridden'
  if (source === 'group') return 'inherited'
  return projectScope ? 'project' : null
}

/** Lists only the origins a window can show. Group windows and projects without a group show none. */
export function legendOrigins(projectScope: boolean): TimelineOrigin[] {
  return projectScope ? ['overridden', 'inherited', 'project'] : []
}
