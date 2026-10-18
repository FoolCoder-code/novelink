import { onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import { createEntry, deleteType, type EffectiveType } from '@/api/world'
import { useEntryNavigation } from '@/composables/useEntryNavigation'
import { useVersionSwitch } from '@/composables/useVersionSwitch'
import { useLabel } from '@/i18n/label'
import { useConfirmStore } from '@/stores/confirm'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'

export type TypeMenuItemId = 'newEntry' | 'slots' | 'switchVersion' | 'delete'

export interface TypeMenuItem {
  id: TypeMenuItemId
  label: string
  danger: boolean
}

export interface TypeMenuSeparator {
  id: string
  separator: true
}

export type TypeMenuRow = TypeMenuItem | TypeMenuSeparator

// Render order of the groups. Dangerous actions stay in the last group.
const GROUP_ORDER = ['create', 'navigate', 'danger'] as const
type TypeMenuGroup = (typeof GROUP_ORDER)[number]

interface TypeMenuDef {
  id: TypeMenuItemId
  group: TypeMenuGroup
  danger: boolean
  label: (type: EffectiveType) => string
  /** Hidden items are left out, so keyboard focus never lands on them. */
  visible: (type: EffectiveType) => boolean
  run: (type: EffectiveType) => Promise<void>
}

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

  async function removeType(type: EffectiveType) {
    const id = type.entryType.id
    const name = type.entryType.name
    const count = db.counts[id] ?? 0
    if (count > 0) {
      toast.push(
        label(`此類型還有 ${count} 個條目，請先刪除或移動。`, `This type still has ${count} entries. Delete or move them first.`),
        'error',
      )
      return
    }
    const ok = await confirm.ask({
      title: label('刪除類型', 'Delete type'),
      text: label(`刪除「${name}」後無法復原，其欄位設計也會一併移除。`, `Deleting "${name}" cannot be undone. Its slots go with it.`),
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

  const defs: TypeMenuDef[] = [
    {
      id: 'newEntry',
      group: 'create',
      danger: false,
      label: () => label('新增條目', 'New entry'),
      visible: () => true,
      run: newEntry,
    },
    {
      id: 'slots',
      group: 'navigate',
      danger: false,
      label: () => label('欄位設計', 'Slots'),
      visible: () => true,
      run: openSlots,
    },
    {
      id: 'switchVersion',
      group: 'navigate',
      danger: false,
      label: () =>
        versions.mode.value === 'toGroup'
          ? label('切換到群組版', 'Go to group version')
          : label('切換到專案版', 'Go to project version'),
      // A project type has a group copy only when the group owns it. From a group, the project copy depends on a loaded member.
      visible: (type) =>
        versions.canSwitch.value && (versions.mode.value !== 'toGroup' || db.isGroupType(type.entryType.id)),
      run: switchVersion,
    },
    {
      id: 'delete',
      group: 'danger',
      danger: true,
      label: () => label('刪除類型', 'Delete type'),
      visible: canDelete,
      run: removeType,
    },
  ]

  // Empty groups are skipped, so a divider only ever sits between two non-empty groups.
  function itemsFor(type: EffectiveType): TypeMenuRow[] {
    const rows: TypeMenuRow[] = []
    for (const group of GROUP_ORDER) {
      const items = defs
        .filter((def) => def.group === group && def.visible(type))
        .map((def) => ({ id: def.id, label: def.label(type), danger: def.danger }))
      if (items.length === 0) continue
      if (rows.length > 0) rows.push({ id: `separator:${group}`, separator: true })
      rows.push(...items)
    }
    return rows
  }

  async function run(id: TypeMenuItemId, type: EffectiveType) {
    const def = defs.find((d) => d.id === id)
    if (def?.visible(type)) await def.run(type)
  }

  onMounted(() => void versions.loadCandidates())
  watch(versions.mode, () => void versions.loadCandidates())

  return { itemsFor, run, canDelete }
}
