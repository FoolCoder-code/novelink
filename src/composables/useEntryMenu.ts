import { onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { EntrySummary } from '@/api/summary'
import {
  moveEntryToGroup,
  moveEntryToProject,
  previewEntryMove,
  type EntryMovePreview,
  type MoveDirection,
} from '@/api/world'
import { useEntryNavigation } from '@/composables/useEntryNavigation'
import { useVersionSwitch } from '@/composables/useVersionSwitch'
import { useLabel } from '@/i18n/label'
import { useConfirmStore } from '@/stores/confirm'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'

export type EntryMenuEntry = Pick<EntrySummary, 'id' | 'typeId' | 'handle' | 'name' | 'source'>
export type EntryMenuItemId = 'copyHandle' | 'delete' | 'switchVersion' | 'move'

export interface EntryMenuItem {
  id: EntryMenuItemId
  label: string
  danger: boolean
}

export interface EntryMenuSeparator {
  id: string
  separator: true
}

export type EntryMenuRow = EntryMenuItem | EntryMenuSeparator

// Render order of the groups. Dangerous actions stay in the last group.
const GROUP_ORDER = ['copy', 'navigate', 'structure', 'danger'] as const
type EntryMenuGroup = (typeof GROUP_ORDER)[number]

interface EntryMenuDef {
  id: EntryMenuItemId
  group: EntryMenuGroup
  danger: boolean
  label: (entry: EntryMenuEntry) => string
  /** Hidden items are left out, so keyboard focus never lands on them. */
  visible: (entry: EntryMenuEntry) => boolean
  run: (entry: EntryMenuEntry) => Promise<void>
}

/** Actions for the entry context menu. A new item goes in its group; the menu orders groups and separates them. */
export function useEntryMenu() {
  const db = useDbStore()
  const session = useSessionStore()
  const confirm = useConfirmStore()
  const toast = useToastStore()
  const router = useRouter()
  const label = useLabel()
  const versions = useVersionSwitch()
  const { entryPath } = useEntryNavigation()

  async function copyHandle(entry: EntryMenuEntry) {
    const text = `@${entry.handle || entry.name}`
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      toast.push(label('複製代號失敗，請再試一次。', 'Could not copy the handle. Try again.'), 'error')
      return
    }
    toast.push(label(`已複製 ${text}`, `Copied ${text}`), 'success')
  }

  // Mirrors DbEntryLayout's remove(). Leaves the entry page first, so the unsaved-changes guard runs before the delete.
  async function removeEntry(entry: EntryMenuEntry) {
    const name = entry.name || label('條目', 'entry')
    const ok = await confirm.ask({
      title: label('刪除條目', 'Delete entry'),
      text: label(`刪除「${name}」後無法復原，關係、事件與出現紀錄也會一併移除，未儲存的變更會遺失。`, 'Deleting cannot be undone.'),
      confirmLabel: label('刪除', 'Delete'),
      danger: true,
    })
    if (!ok) return
    if (router.currentRoute.value.params.entryId === entry.id) {
      const base = session.kind === 'group' ? '/group/db' : '/db'
      await router.push(`${base}/${entry.typeId}`)
      if (router.currentRoute.value.params.entryId === entry.id) return
    }
    if (!(await db.removeEntry(entry.id))) return
    toast.push(label(`已刪除條目：${name}`, `Deleted entry: ${name}`), 'success')
  }

  // Only from a project window with a usable group: own entries go to the group, group entries to the project.
  function moveDirectionOf(entry: EntryMenuEntry): MoveDirection | null {
    if (session.kind !== 'project' || versions.mode.value !== 'toGroup' || !versions.canSwitch.value) return null
    if (entry.source === 'own') return 'toGroup'
    return entry.source === 'group' ? 'toProject' : null
  }

  function toProjectWarning(preview: EntryMovePreview): string {
    const lines: string[] = []
    if (preview.affectsGroupRelations) {
      const n = preview.relationsMoved
      lines.push(label(`${n} 條關係會變成只在此專案可見，其他專案看不到。`, `${n} relations will become visible only in this project.`))
    }
    if (preview.groupEventLinks > 0) {
      const m = preview.groupEventLinks
      lines.push(label(`${m} 個群組事件的參與與地點會被移除。`, `${m} group event links will be removed.`))
    }
    return lines.join(' ')
  }

  // Leaves the entry page so the unsaved-changes guard runs before the move. Resolves false when the guard blocks it.
  async function leaveEntryPage(entry: EntryMenuEntry): Promise<boolean> {
    const base = session.kind === 'group' ? '/group/db' : '/db'
    await router.push(`${base}/${entry.typeId}`)
    return router.currentRoute.value.params.entryId !== entry.id
  }

  async function moveEntry(entry: EntryMenuEntry) {
    const direction = moveDirectionOf(entry)
    if (!direction) return
    let preview: EntryMovePreview
    try {
      preview = await previewEntryMove(entry.id)
    } catch (e) {
      toast.pushError(e)
      return
    }
    if (preview.blockedReason) {
      toast.push(preview.blockedReason, 'error')
      return
    }
    if (direction === 'toProject' && (preview.affectsGroupRelations || preview.groupEventLinks > 0)) {
      const ok = await confirm.ask({
        title: label('移到專案', 'Move to project'),
        text: toProjectWarning(preview),
        confirmLabel: label('移到專案', 'Move'),
        danger: true,
      })
      if (!ok) return
    }
    const wasOpen = router.currentRoute.value.params.entryId === entry.id
    if (wasOpen && !(await leaveEntryPage(entry))) return

    let failure: unknown = null
    try {
      if (direction === 'toGroup') await moveEntryToGroup(entry.id)
      else await moveEntryToProject(entry.id, true)
    } catch (e) {
      failure = e
    }
    await db.refresh()
    if (wasOpen) await router.push(entryPath(entry.typeId, entry.id))
    if (failure !== null) {
      toast.pushError(failure)
      return
    }
    toast.push(
      direction === 'toGroup'
        ? label('已移到群組', 'Moved to group')
        : label('已移到專案', 'Moved to project'),
      'success',
    )
  }

  const defs: EntryMenuDef[] = [
    {
      id: 'copyHandle',
      group: 'copy',
      danger: false,
      label: () => label('複製代號', 'Copy handle'),
      visible: () => true,
      run: copyHandle,
    },
    {
      id: 'switchVersion',
      group: 'navigate',
      danger: false,
      label: () =>
        versions.mode.value === 'toGroup'
          ? label('切換到群組版', 'Go to group version')
          : label('切換到專案版', 'Go to project version'),
      visible: (entry) => versions.canSwitch.value && versions.counterpartOf(entry.typeId, entry.id) !== null,
      run: (entry) => versions.switchToEntry(entry.typeId, entry.id),
    },
    {
      id: 'move',
      group: 'structure',
      danger: false,
      label: (entry) =>
        moveDirectionOf(entry) === 'toProject'
          ? label('移到專案', 'Move to project')
          : label('移到群組', 'Move to group'),
      visible: (entry) => moveDirectionOf(entry) !== null,
      run: moveEntry,
    },
    {
      id: 'delete',
      group: 'danger',
      danger: true,
      label: () => label('刪除', 'Delete'),
      visible: (entry) => entry.source === 'own',
      run: removeEntry,
    },
  ]

  // Empty groups are skipped, so a divider only ever sits between two non-empty groups.
  function itemsFor(entry: EntryMenuEntry): EntryMenuRow[] {
    const rows: EntryMenuRow[] = []
    for (const group of GROUP_ORDER) {
      const items = defs
        .filter((def) => def.group === group && def.visible(entry))
        .map((def) => ({ id: def.id, label: def.label(entry), danger: def.danger }))
      if (items.length === 0) continue
      if (rows.length > 0) rows.push({ id: `separator:${group}`, separator: true })
      rows.push(...items)
    }
    return rows
  }

  async function run(id: EntryMenuItemId, entry: EntryMenuEntry) {
    const def = defs.find((d) => d.id === id)
    if (def?.visible(entry)) await def.run(entry)
  }

  onMounted(() => void versions.loadCandidates())
  watch(versions.mode, () => void versions.loadCandidates())

  return { itemsFor, run }
}
