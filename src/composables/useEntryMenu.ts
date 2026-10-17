import { onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { EntrySummary } from '@/api/summary'
import { useVersionSwitch } from '@/composables/useVersionSwitch'
import { useLabel } from '@/i18n/label'
import { useConfirmStore } from '@/stores/confirm'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'

export type EntryMenuEntry = Pick<EntrySummary, 'id' | 'typeId' | 'handle' | 'name' | 'source'>
export type EntryMenuItemId = 'copyHandle' | 'delete' | 'switchVersion'

export interface EntryMenuItem {
  id: EntryMenuItemId
  label: string
  danger: boolean
}

interface EntryMenuDef {
  id: EntryMenuItemId
  danger: boolean
  label: () => string
  /** Hidden items are left out, so keyboard focus never lands on them. */
  visible: (entry: EntryMenuEntry) => boolean
  run: (entry: EntryMenuEntry) => Promise<void>
}

/** Actions for the entry context menu. Append new items to `defs`; the menu renders them in order. */
export function useEntryMenu() {
  const db = useDbStore()
  const session = useSessionStore()
  const confirm = useConfirmStore()
  const toast = useToastStore()
  const router = useRouter()
  const label = useLabel()
  const versions = useVersionSwitch()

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

  const defs: EntryMenuDef[] = [
    {
      id: 'copyHandle',
      danger: false,
      label: () => label('複製代號', 'Copy handle'),
      visible: () => true,
      run: copyHandle,
    },
    {
      id: 'delete',
      danger: true,
      label: () => label('刪除', 'Delete'),
      visible: (entry) => entry.source === 'own',
      run: removeEntry,
    },
    {
      id: 'switchVersion',
      danger: false,
      label: () =>
        versions.mode.value === 'toGroup'
          ? label('切換到群組版', 'Go to group version')
          : label('切換到專案版', 'Go to project version'),
      visible: (entry) => versions.canSwitch.value && versions.counterpartOf(entry.typeId, entry.id) !== null,
      run: (entry) => versions.switchToEntry(entry.typeId, entry.id),
    },
  ]

  function itemsFor(entry: EntryMenuEntry): EntryMenuItem[] {
    return defs
      .filter((def) => def.visible(entry))
      .map((def) => ({ id: def.id, label: def.label(), danger: def.danger }))
  }

  async function run(id: EntryMenuItemId, entry: EntryMenuEntry) {
    const def = defs.find((d) => d.id === id)
    if (def?.visible(entry)) await def.run(entry)
  }

  onMounted(() => void versions.loadCandidates())
  watch(versions.mode, () => void versions.loadCandidates())

  return { itemsFor, run }
}
