import { computed, nextTick, ref } from 'vue'
import { useRouter } from 'vue-router'
import { listRegistryProjects, type ProjectRecord } from '@/api/registry'
import type { EntrySummary } from '@/api/summary'
import { labelNow } from '@/i18n/label'
import { logInfo } from '@/log'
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
  if (segs.length === 1 && segs[0] === 'graph') return '/group/graph'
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
  if (rest.length === 1 && rest[0] === 'graph') return '/graph'
  if (rest[0] === 'db') return `/${rest.join('/')}`
  return '/db'
}

// Falls back to the scope's DB root when the path's type is not in the loaded list.
function fallbackIfMissing(path: string, hasType: (id: string) => boolean): string {
  const segs = segments(path)
  const base = segs[0] === 'group' ? 1 : 0
  if (segs[base] !== 'db' || segs[base + 1] === undefined) return path
  return hasType(segs[base + 1]) ? path : `/${segs.slice(0, base + 1).join('/')}`
}

/** Maps the current route path to the same place in the other version (group or project). */
export function targetPath(currentPath: string, ctx: TargetContext): string {
  return ctx.mode === 'toGroup' ? toGroupPath(currentPath, ctx) : toProjectPath(currentPath)
}

/** The entry's page in the other version, or null when the group has no copy of it. */
export function entryTargetPath(typeId: string, entryId: string, ctx: TargetContext): string | null {
  const path = `/db/${typeId}/${entryId}`
  if (ctx.mode === 'toProject') return toProjectPath(path)
  const mapped = toGroupPath(path, ctx)
  return mapped === '/group/db' ? null : mapped
}

interface SwitchTimes {
  started: number
  opened: number
  reloaded: number
  routed: number
}

// Phase timings only. No paths, names or ids.
function logSwitch(m: VersionMode, t: SwitchTimes) {
  const ms = (from: number, to: number) => Math.round(to - from)
  logInfo(
    `version_switch mode=${m} open_ms=${ms(t.started, t.opened)} reload_ms=${ms(t.opened, t.reloaded)} route_ms=${ms(t.reloaded, t.routed)}`,
  )
}

const groupUnavailable = () => labelNow('群組目前無法使用', 'The group is unavailable')
const groupFolderMissing = () => labelNow('找不到群組資料夾', 'Group folder not found')
const noMember = () => labelNow('沒有成員專案', 'No member project')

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
    if (mode.value === 'toProject') return candidates.value.length === 0 ? noMember() : null
    if (info.groupStatus === 'unavailable' || info.groupStatus === 'idMismatch') return groupUnavailable()
    if (!info.groupFolder) return groupFolderMissing()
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
    if (!m) return
    await go(m, targetPath(router.currentRoute.value.path, context(m)), projectFolder)
  }

  /** The entry's page in the other version, or null when there is none to go to. */
  function counterpartOf(typeId: string, entryId: string): string | null {
    const m = mode.value
    return m ? entryTargetPath(typeId, entryId, context(m)) : null
  }

  // Does nothing when the other version has no copy of the entry.
  async function switchToEntry(typeId: string, entryId: string, projectFolder?: string) {
    const m = mode.value
    const target = counterpartOf(typeId, entryId)
    if (m && target !== null) await go(m, target, projectFolder)
  }

  async function go(m: VersionMode, target: string, projectFolder?: string) {
    const info = session.info
    if (!info || reason.value !== null) return
    try {
      const started = performance.now()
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
      if (opened) {
        const openedAt = performance.now()
        // The App's session watcher resets the DB on the open; wait for it before reloading.
        await nextTick()
        await db.reloadScope()
        const reloaded = performance.now()
        await router.push(fallbackIfMissing(target, (id) => db.typeById(id) !== undefined))
        logSwitch(m, { started, opened: openedAt, reloaded, routed: performance.now() })
      }
    } catch (e) {
      toast.pushError(e)
    }
  }

  return { mode, canSwitch, reason, candidates, loadCandidates, switchTo, switchToEntry, counterpartOf }
}
