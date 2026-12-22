import { onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { EntrySummary } from '@/api/summary'
import { formatMention } from '@/db/mention'
import {
  moveEntryToGroup,
  moveEntryToProject,
  previewEntryMove,
  type EntryMovePreview,
  type MoveDirection,
} from '@/api/world'
import { useEntryNavigation } from '@/composables/useEntryNavigation'
import { useMenuItem, arrangeMenu, type MenuRow } from '@/composables/menuModel'
import { useVersionSwitch } from '@/composables/useVersionSwitch'
import { useLabel } from '@/i18n/label'
import { useConfirmStore } from '@/stores/confirm'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import { deleteNote } from '@/stores/undo'

export type EntryMenuEntry = Pick<EntrySummary, 'id' | 'typeId' | 'handle' | 'name' | 'source'>

/** Actions for the entry context menu. Every entry menu lists the same items in the same order. */
export function useEntryMenu() {
  const db = useDbStore()
  const session = useSessionStore()
  const confirm = useConfirmStore()
  const toast = useToastStore()
  const router = useRouter()
  const label = useLabel()
  const versions = useVersionSwitch()
  const { entryPath } = useEntryNavigation()
  const menuItem = useMenuItem()

  async function copyHandle(entry: EntryMenuEntry) {
    const text = formatMention({ handle: entry.handle || entry.name })
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      toast.push(label('複製代號失敗，請再試一次。', 'Could not copy the handle. Try again.'), 'error')
      return
    }
    toast.push(label(`已複製 ${text}`, `Copied ${text}`), 'success')
  }

  // Mirrors DbEntryLayout's remove(). Leaves the entry page first, so the unsaved-changes guard runs before the delete.
  async function remove(entry: EntryMenuEntry) {
    const name = entry.name || label('條目', 'entry')
    const ok = await confirm.ask({
      title: label('刪除條目', 'Delete entry'),
      text: label(`刪除「${name}」？關係、事件與出現紀錄也會一併移除，未儲存的變更會遺失。${deleteNote().zh}`, `Delete "${name}"? ${deleteNote().en}`),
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

  function moveReasonOf(entry: EntryMenuEntry): string | undefined {
    if (moveDirectionOf(entry)) return undefined
    if (session.kind !== 'project') return label('請在專案視窗移動條目', 'Move entries from a project window')
    if (!versions.canSwitch.value || versions.mode.value !== 'toGroup') return noGroupReason()
    return label('覆寫的群組條目不能移動', 'Overridden group entries cannot be moved')
  }

  function noGroupReason(): string {
    return versions.reason.value ?? label('沒有附加群組', 'No group is attached')
  }

  function switchReasonOf(entry: EntryMenuEntry): string | undefined {
    if (!versions.canSwitch.value) return noGroupReason()
    if (versions.counterpartOf(entry.typeId, entry.id) === null) {
      return label('此條目在另一個 View 沒有對應條目', 'This entry has no counterpart in the other View')
    }
    return undefined
  }

  function deleteReasonOf(entry: EntryMenuEntry): string | undefined {
    if (entry.source === 'own') return undefined
    return label('群組條目不能在專案中刪除，請到群組視窗', 'Group entries cannot be deleted from a project')
  }

  // The move also writes the group file, which undo cannot reverse, so the history is cleared for good.
  function moveWarning(preview: EntryMovePreview): string {
    const lines = [
      label(
        '專案的復原歷史會清空，先前的操作都不能再復原，把條目搬回來也不會恢復。',
        'The undo history of this project will be cleared. Moving the entry back does not restore it.',
      ),
    ]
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
    const title = direction === 'toGroup' ? label('移到群組', 'Move to group') : label('移到專案', 'Move to project')
    const ok = await confirm.ask({ title, text: moveWarning(preview), confirmLabel: title, danger: true })
    if (!ok) return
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

  // Rows for one entry. Items that do not apply stay in place, disabled, with the reason.
  function itemsFor(entry: EntryMenuEntry): MenuRow[] {
    const switchTarget = versions.mode.value === 'toGroup' ? 'group' : 'project'
    return arrangeMenu([
      menuItem('copyHandle', () => copyHandle(entry)),
      menuItem('switchView', () => versions.switchToEntry(entry.typeId, entry.id), {
        target: switchTarget,
        disabledReason: switchReasonOf(entry),
      }),
      menuItem('rename', () => undefined, {
        disabledReason: label('請在條目頁的名稱欄修改', 'Edit the name in the entry page'),
      }),
      menuItem('move', () => moveEntry(entry), {
        target: entry.source === 'group' ? 'project' : 'group',
        disabledReason: moveReasonOf(entry),
      }),
      menuItem('delete', () => remove(entry), { disabledReason: deleteReasonOf(entry) }),
    ])
  }

  onMounted(() => void versions.loadCandidates())
  watch(versions.mode, () => void versions.loadCandidates())

  return { itemsFor, remove }
}
