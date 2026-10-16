import type { EntrySummary } from '@/api/summary'

export type VersionMode = 'toGroup' | 'toProject'

export interface TargetContext {
  mode: VersionMode
  summaries: readonly Pick<EntrySummary, 'id' | 'typeId' | 'source'>[]
  isGroupType: (typeId: string) => boolean
}

const ENTRY_TABS = new Set(['relations', 'appearances'])

function segments(path: string): string[] {
  return path.split('/').filter((s) => s !== '')
}

function toGroupPath(path: string, ctx: TargetContext): string {
  const segs = segments(path)
  const whole = '/group/db'
  if (segs.length === 1 && segs[0] === 'timeline') return '/group/timeline'
  if (segs[0] !== 'db' || segs.length < 2) return whole

  const [, typeId, third, tab] = segs
  const groupType = ctx.isGroupType(typeId)
  if (segs.length === 2) return groupType ? `/group/db/${typeId}` : whole
  if (third === 'slots') {
    if (segs.length !== 3) return whole
    return groupType ? `/group/db/${typeId}/slots` : whole
  }
  if (segs.length > 4 || (tab !== undefined && !ENTRY_TABS.has(tab))) return whole

  const inGroup = ctx.summaries.some(
    (s) => s.id === third && s.typeId === typeId && (s.source === 'group' || s.source === 'overridden'),
  )
  if (!inGroup) return whole
  return `/group/db/${typeId}/${third}${tab ? `/${tab}` : ''}`
}

function toProjectPath(path: string): string {
  const segs = segments(path)
  const rest = segs[0] === 'group' ? segs.slice(1) : segs
  if (rest.length === 1 && rest[0] === 'timeline') return '/timeline'
  if (rest[0] === 'db') return `/${rest.join('/')}`
  return '/db'
}

/** Maps the current route path to the same place in the other version (group or project). */
export function targetPath(currentPath: string, ctx: TargetContext): string {
  return ctx.mode === 'toGroup' ? toGroupPath(currentPath, ctx) : toProjectPath(currentPath)
}
