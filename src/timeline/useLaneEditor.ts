import { computed, ref, type Ref } from 'vue'
import { createLane, deleteLane, listLanes, reorderLanes, updateLane, type Lane } from '@/api/timeline'
import type { Shape } from '@/db/entityVisual'
import { DEFAULT_RULESET_ID } from '@/db/slots'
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

interface LaneDraft {
  name: string
  shape: Shape
  color: string | null
  rulesetId: string
}

const BLANK_LANE: LaneDraft = { name: '', shape: 'circle', color: null, rulesetId: DEFAULT_RULESET_ID }

/** The lane form and the lane list actions: add, edit, hide, delete and reorder. */
export function useLaneEditor(deps: LaneEditorDeps) {
  const label = useLabel()
  const toast = useToastStore()
  const confirm = useConfirmStore()
  const laneFormOpen = ref(false)
  const laneNameInvalid = ref(false)
  const newLaneName = ref('')
  const newLaneShape = ref<Shape>('circle')
  const newLaneColor = ref<string | null>(null)
  /** The calendar a new lane uses. An existing lane keeps its own, shown disabled in the form. */
  const newLaneRulesetId = ref(DEFAULT_RULESET_ID)
  /** The lane being edited, or null while the form adds one. */
  const editingLaneId = ref<string | null>(null)
  const renameInvalidId = ref<string | null>(null)
  let opened: LaneDraft = BLANK_LANE
  const laneFormDirty = computed(
    () =>
      laneFormOpen.value &&
      (newLaneName.value.trim() !== opened.name.trim() ||
        newLaneShape.value !== opened.shape ||
        newLaneColor.value !== opened.color ||
        newLaneRulesetId.value !== opened.rulesetId),
  )

  function laneName(laneId: string | null): string {
    if (laneId === null) return label('未分軌', 'No lane')
    return deps.lanes.value.find((lane) => lane.id === laneId)?.name ?? ''
  }

  function fillLaneForm(draft: LaneDraft, editingId: string | null) {
    opened = draft
    newLaneName.value = draft.name
    newLaneShape.value = draft.shape
    newLaneColor.value = draft.color
    newLaneRulesetId.value = draft.rulesetId
    editingLaneId.value = editingId
    laneFormOpen.value = true
  }

  /** Opening the lane form first settles the event panel, so an unsaved event asks before it is dropped. */
  async function openLaneForm() {
    if (!(await deps.leavePanel())) return
    fillLaneForm(BLANK_LANE, null)
  }

  /** Edits an own lane in the same form. Group lanes are read-only here. */
  async function openLaneEdit(id: string) {
    const lane = deps.lanes.value.find((candidate) => candidate.id === id && candidate.origin === 'own')
    if (!lane || !(await deps.leavePanel())) return
    fillLaneForm({ name: lane.name, shape: lane.shape, color: lane.color, rulesetId: lane.rulesetId }, id)
  }

  async function cancelLaneForm() {
    await deps.leavePanel()
  }

  function closeLaneForm() {
    laneFormOpen.value = false
    laneNameInvalid.value = false
    newLaneName.value = ''
    editingLaneId.value = null
  }

  async function saveLane() {
    const name = newLaneName.value.trim()
    const shape = newLaneShape.value
    const color = newLaneColor.value
    const rulesetId = newLaneRulesetId.value
    if (!name) {
      laneNameInvalid.value = true
      toast.push(labelNow('軌道名稱不可為空', 'Lane name is required'), 'error')
      return
    }
    if (isLaneNameTaken(name, deps.lanes.value, editingLaneId.value)) {
      laneNameInvalid.value = true
      toast.push(labelNow('軌道名稱已存在', 'Lane name already exists'), 'error')
      return
    }
    try {
      if (editingLaneId.value) await updateLane(editingLaneId.value, name, shape, color, rulesetId)
      else await createLane(name, shape, color, rulesetId)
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
    const lane = deps.lanes.value.find((candidate) => candidate.id === id)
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
      if (lane) await updateLane(id, next, lane.shape, lane.color, lane.rulesetId)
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
      text: labelNow(`刪除「${name}」？軌道上的事件會變成未分軌。`, `Delete "${name}"? Its events become No lane.`),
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
    laneFormDirty,
    laneNameInvalid,
    newLaneName,
    newLaneShape,
    newLaneColor,
    newLaneRulesetId,
    editingLaneId,
    renameInvalidId,
    laneName,
    openLaneForm,
    openLaneEdit,
    cancelLaneForm,
    closeLaneForm,
    saveLane,
    toggleLane,
    renameLaneTo,
    removeLane,
    moveLane,
  }
}
