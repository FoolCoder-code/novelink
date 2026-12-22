import { onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import { createEntry, deleteType, type EffectiveType } from '@/api/world'
import { useEntryNavigation } from '@/composables/useEntryNavigation'
import { useMenuItem, arrangeMenu, type MenuRow } from '@/composables/menuModel'
import { useVersionSwitch } from '@/composables/useVersionSwitch'
import { useLabel } from '@/i18n/label'
import { useConfirmStore } from '@/stores/confirm'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import { deleteNote } from '@/stores/undo'

/** Actions for the type sidebar's context menu and its Delete button. Group types are group-owned, so a project cannot delete them. */
export function useTypeMenu() {
  const db = useDbStore()
  const session = useSessionStore()
  const confirm = useConfirmStore()
  const toast = useToastStore()
  const router = useRouter()
  const label = useLabel()
  const versions = useVersionSwitch()
  const { entryPath } = useEntryNavigation()
  const menuItem = useMenuItem()

  function base(typeId: string): string {
    return session.kind === 'group' ? `/group/db/${typeId}` : `/db/${typeId}`
  }

  function scopeRoot(): string {
    return session.kind === 'group' ? '/group/db' : '/db'
  }

  function canDelete(type: EffectiveType): boolean {
    return type.source === 'own'
  }

  async function newEntry(type: EffectiveType) {
    try {
      const entry = await createEntry(type.entryType.id, '新條目')
      await db.refresh()
      await router.push(entryPath(type.entryType.id, entry.id))
    } catch (e) {
      toast.pushError(e)
    }
  }

  async function openSlots(type: EffectiveType) {
    await router.push(`${base(type.entryType.id)}/slots`)
  }

  // Pushes the type first so the version switch maps this type, not the route it was opened from.
  async function switchVersion(type: EffectiveType) {
    await router.push(base(type.entryType.id))
    await versions.switchTo()
  }

  function switchReasonOf(type: EffectiveType): string | undefined {
    if (!versions.canSwitch.value) return versions.reason.value ?? label('沒有附加群組', 'No group is attached')
    if (versions.mode.value === 'toGroup' && !db.isGroupType(type.entryType.id)) {
      return label('此類型不在群組中，沒有群組 View', 'This type is not in the group, so it has no group View')
    }
    return undefined
  }

  // Event entries come from the timeline, so the type cannot take new entries here.
  function newEntryReasonOf(type: EffectiveType): string | undefined {
    if (type.entryType.systemKey === 'event') return label('事件請在時間軸新增', 'Add events from the timeline')
    return undefined
  }

  function deleteReasonOf(type: EffectiveType): string | undefined {
    if (!canDelete(type)) return label('群組類型不能在專案中刪除，請到群組視窗', 'Group types cannot be deleted from a project')
    if (type.entryType.undeletable) return label('系統類型不可刪除', 'System types cannot be deleted')
    const count = db.counts[type.entryType.id] ?? 0
    if (count > 0) {
      return label(`此類型還有 ${count} 個條目，請先刪除或移動。`, `This type still has ${count} entries. Delete or move them first.`)
    }
    return undefined
  }

  // Also the Delete button's path, so a blocked delete still says why through the toast.
  async function removeType(type: EffectiveType) {
    const id = type.entryType.id
    const name = type.entryType.name
    const blocked = deleteReasonOf(type)
    if (blocked) {
      toast.push(blocked, 'error')
      return
    }
    const ok = await confirm.ask({
      title: label('刪除類型', 'Delete type'),
      text: label(`刪除「${name}」？其欄位設計也會一併移除。${deleteNote().zh}`, `Delete "${name}"? Its slots go with it. ${deleteNote().en}`),
      confirmLabel: label('刪除', 'Delete'),
      danger: true,
    })
    if (!ok) return
    // Leaves the type page first so the unsaved-changes guard runs before the delete.
    if (router.currentRoute.value.params.typeId === id) {
      const next = db.types.find((t) => t.entryType.id !== id)
      await router.push(next ? base(next.entryType.id) : scopeRoot())
      if (router.currentRoute.value.params.typeId === id) return
    }
    try {
      await deleteType(id)
    } catch (e) {
      toast.pushError(e)
      return
    }
    await db.refresh()
    toast.push(label(`已刪除類型：${name}`, `Deleted type: ${name}`), 'success')
  }

  // Rows for one type. Items that do not apply stay in place, disabled, with the reason.
  function itemsFor(type: EffectiveType): MenuRow[] {
    return arrangeMenu([
      menuItem('newEntry', () => newEntry(type), { disabledReason: newEntryReasonOf(type) }),
      menuItem('copyHandle', () => undefined, { disabledReason: label('類型沒有代號', 'Types have no handle') }),
      menuItem('slots', () => openSlots(type)),
      menuItem('switchView', () => switchVersion(type), {
        target: versions.mode.value === 'toGroup' ? 'group' : 'project',
        disabledReason: switchReasonOf(type),
      }),
      menuItem('rename', () => undefined, {
        disabledReason: label('目前不能在這裡修改類型名稱', 'Type names cannot be changed here yet'),
      }),
      menuItem('move', () => undefined, {
        disabledReason: label('類型不能在專案與群組之間移動', 'Types cannot be moved between project and group'),
      }),
      menuItem('delete', () => removeType(type), { disabledReason: deleteReasonOf(type) }),
    ])
  }

  onMounted(() => void versions.loadCandidates())
  watch(versions.mode, () => void versions.loadCandidates())

  return { itemsFor, removeType, canDelete, deleteReasonOf }
}
