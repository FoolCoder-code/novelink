import { ref, type Ref } from 'vue'
import { createLane, deleteLane, listLanes, renameLane, reorderLanes, type Lane } from '@/api/timeline'
import { labelNow, useLabel } from '@/i18n/label'
import { isLaneNameTaken } from '@/timeline/lane'
import { useConfirmStore } from '@/stores/confirm'
import { useToastStore } from '@/stores/toast'

export interface LaneEditorDeps {
  lanes: Ref<Lane[]>
  hiddenLanes: Ref<string[]>
  /** Settles the event panel first. Resolves false when the user keeps a draft. */
  leavePanel: () => Promise<boolean>
  reload: () => Promise<void>
}

/** The lane form and the lane list actions: add, rename, hide, delete and reorder. */
export function useLaneEditor(deps: LaneEditorDeps) {
  const label = useLabel()
  const toast = useToastStore()
  const confirm = useConfirmStore()
  const laneFormOpen = ref(false)
  const laneNameInvalid = ref(false)
  const newLaneName = ref('')
  const renameInvalidId = ref<string | null>(null)

  function laneName(laneId: string | null): string {
    if (laneId === null) return label('未分軌', 'No lane')
    return deps.lanes.value.find((lane) => lane.id === laneId)?.name ?? ''
  }

  /** Opening the lane form first settles the event panel, so an unsaved event asks before it is dropped. */
  async function openLaneForm() {
    if (!(await deps.leavePanel())) return
    laneFormOpen.value = true
  }

  async function cancelLaneForm() {
    await deps.leavePanel()
  }

  function closeLaneForm() {
    laneFormOpen.value = false
    laneNameInvalid.value = false
    newLaneName.value = ''
  }

  async function addLane() {
    const name = newLaneName.value.trim()
    if (!name) {
      laneNameInvalid.value = true
      toast.push(labelNow('軌道名稱不可為空', 'Lane name is required'), 'error')
      return
    }
    if (isLaneNameTaken(name, deps.lanes.value)) {
      laneNameInvalid.value = true
      toast.push(labelNow('軌道名稱已存在', 'Lane name already exists'), 'error')
      return
    }
    try {
      await createLane(name)
      closeLaneForm()
      deps.lanes.value = await listLanes()
    } catch (e) {
      toast.pushError(e)
    }
  }

  function toggleLane(key: string) {
    deps.hiddenLanes.value = deps.hiddenLanes.value.includes(key)
      ? deps.hiddenLanes.value.filter((k) => k !== key)
      : [...deps.hiddenLanes.value, key]
  }

  async function renameLaneTo(id: string, name: string) {
    const next = name.trim()
    renameInvalidId.value = null
    if (isLaneNameTaken(next, deps.lanes.value, id)) {
      renameInvalidId.value = id
      toast.push(labelNow('軌道名稱已存在', 'Lane name already exists'), 'error')
      return
    }
    if (!next) {
      toast.push(labelNow('軌道名稱不可為空', 'Lane name is required'), 'error')
      await deps.reload()
      return
    }
    try {
      await renameLane(id, next)
      await deps.reload()
    } catch (e) {
      toast.pushError(e)
      await deps.reload()
    }
  }

  async function removeLane(id: string) {
    const name = laneName(id)
    const ok = await confirm.ask({
      title: labelNow('刪除軌道', 'Delete lane'),
      text: labelNow(`刪除「${name}」？軌道上的事件會變成未分軌。`, `Delete "${name}"? Its events become unlaned.`),
      confirmLabel: labelNow('刪除', 'Delete'),
      danger: true,
    })
    if (!ok) return
    try {
      await deleteLane(id)
      deps.hiddenLanes.value = deps.hiddenLanes.value.filter((k) => k !== id)
    } catch (e) {
      toast.pushError(e)
    }
    await deps.reload()
  }

  /** Reorders the project's own lanes. Group lanes keep their place after them. */
  async function moveLane(id: string, delta: -1 | 1) {
    const ids = deps.lanes.value.filter((lane) => lane.origin === 'own').map((lane) => lane.id)
    const from = ids.indexOf(id)
    const to = from + delta
    if (from < 0 || to < 0 || to >= ids.length) return
    ;[ids[from], ids[to]] = [ids[to], ids[from]]
    try {
      await reorderLanes(ids)
    } catch (e) {
      toast.pushError(e)
    }
    await deps.reload()
  }

  return {
    laneFormOpen,
    laneNameInvalid,
    newLaneName,
    renameInvalidId,
    laneName,
    openLaneForm,
    cancelLaneForm,
    closeLaneForm,
    addLane,
    toggleLane,
    renameLaneTo,
    removeLane,
    moveLane,
  }
}
