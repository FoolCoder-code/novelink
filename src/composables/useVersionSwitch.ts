import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { listRegistryProjects, type ProjectRecord } from '@/api/registry'
import type { EntrySummary } from '@/api/summary'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'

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

const GROUP_UNAVAILABLE = '群組目前無法使用 The group is unavailable'
const GROUP_FOLDER_MISSING = '找不到群組資料夾 Group folder not found'
const NO_MEMBER = '沒有成員專案 No member project'

export function useVersionSwitch() {
  const session = useSessionStore()
  const db = useDbStore()
  const router = useRouter()
  const toast = useToastStore()
  const candidates = ref<ProjectRecord[]>([])

  const mode = computed<VersionMode | null>(() => {
    const info = session.info
    if (!info) return null
    if (info.kind === 'group') return 'toProject'
    if (info.groupStatus === null || info.groupStatus === 'none') return null
    return 'toGroup'
  })

  const reason = computed<string | null>(() => {
    const info = session.info
    if (!info || mode.value === null) return null
    if (mode.value === 'toProject') return candidates.value.length === 0 ? NO_MEMBER : null
    if (info.groupStatus === 'unavailable' || info.groupStatus === 'idMismatch') return GROUP_UNAVAILABLE
    if (!info.groupFolder) return GROUP_FOLDER_MISSING
    return null
  })

  const canSwitch = computed(() => mode.value !== null && reason.value === null)

  async function loadCandidates() {
    const groupId = session.info?.kind === 'group' ? session.info.id : null
    if (groupId === null) {
      candidates.value = []
      return
    }
    try {
      const all = await listRegistryProjects()
      candidates.value = all
        .filter((p) => p.groupId === groupId && !p.archived && !p.missing)
        .sort((a, b) => b.lastOpened - a.lastOpened)
    } catch (e) {
      candidates.value = []
      toast.pushError(e)
    }
  }

  function context(m: VersionMode): TargetContext {
    return { mode: m, summaries: db.summaries, isGroupType: (id) => db.isGroupType(id) }
  }

  // The target is computed before the session changes, while the project's DB state is still loaded.
  async function switchTo(projectFolder?: string) {
    const m = mode.value
    const info = session.info
    if (!m || !info || reason.value !== null) return
    const target = targetPath(router.currentRoute.value.path, context(m))
    try {
      let opened: boolean
      if (m === 'toGroup') {
        const folder = info.groupFolder
        if (!folder) return
        opened = await session.openGroup(folder)
      } else {
        const folder = projectFolder ?? candidates.value[0]?.path
        if (!folder) return
        opened = await session.openProject(folder)
      }
      if (opened) await router.push(target)
    } catch (e) {
      toast.pushError(e)
    }
  }

  return { mode, canSwitch, reason, candidates, loadCandidates, switchTo }
}
