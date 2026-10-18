<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  SkipBack,
  SkipForward,
  ZoomIn,
  ZoomOut,
} from 'lucide-vue-next'
import {
  applyEventOverrides,
  createEvent,
  createLane,
  deleteEvent,
  deleteLane,
  listEvents,
  listLanes,
  renameLane,
  reorderLanes,
  updateEvent,
  type EffectiveEvent,
  type EventDate,
  type Precision,
  type Lane,
} from '@/api/timeline'
import { getManuscriptTree } from '@/api/manuscript'
import { listEntries } from '@/api/world'
import ViewBar, { type ViewBarOption } from '@/components/db/ViewBar.vue'
import LaneMenu, { type LaneOption } from '@/components/timeline/LaneMenu.vue'
import TimelineLegend from '@/components/timeline/TimelineLegend.vue'
import TimelineOrigin from '@/components/timeline/TimelineOrigin.vue'
import TimelineEventForm, { type EventFormMode } from '@/components/timeline/TimelineEventForm.vue'
import TimelineEventSidebar from '@/components/timeline/TimelineEventSidebar.vue'
import TimelineEventList from '@/components/timeline/TimelineEventList.vue'
import { useUnsavedGuard } from '@/composables/useUnsavedGuard'
import { labelNow, useLabel } from '@/i18n/label'
import { formatDate, ordinal } from '@/timeline/date'
import { draftFromEvent, draftIssue, emptyDraft, planSave, toInput, type EventDraft, type EventField, type OverridePlan } from '@/timeline/draft'
import { ghostSpan } from '@/timeline/ghost'
import { laneNeighbors } from '@/timeline/neighbors'
import { buildLayout } from '@/timeline/layout'
import { sortEvents, type SortKey } from '@/timeline/list'
import { isLaneNameTaken, laneMark, type LaneMark } from '@/timeline/lane'
import { legendOrigins, originOf, type TimelineOrigin as Origin } from '@/timeline/origin'
import {
  adjacentOwnLane,
  beginDrag,
  clampToViewport,
  createKeyedGate,
  describeSpan,
  DRAG_THRESHOLD_PX,
  draftForSpan,
  dragResult,
  hitLane,
  keyboardAction,
  keyboardSpan,
  keptPrecision,
  planDragSave,
  savePrecision,
  rangeIssue,
  sameSpan,
  scheduleDate,
  trackDrag,
  withKeepFine,
  type DragAxis,
  type DragKind,
  type DragState,
  type KeyboardAction,
  type LaneHit,
  type LaneRect,
  type Span,
} from '@/timeline/drag'
import {
  clampStart,
  precisionOf,
  rangeOf,
  SCALES,
  pxPerYear,
  stepStart,
  ticksPerYear,
  TICK_PX,
  unitName,
  ZOOM_LEVELS,
  type AxisSpan,
  type Scale,
} from '@/timeline/scale'
import { useConfirmStore } from '@/stores/confirm'
import { useDirtyStore } from '@/stores/dirty'
import { isKeybindHeld, TIMELINE_KEEP_FINE, useKeybindsStore, type ModifierState } from '@/stores/keybinds'
import { useSessionStore } from '@/stores/session'
import { useTimelineLayoutStore } from '@/stores/timelineLayout'
import { useToastStore } from '@/stores/toast'

type PanelMode = 'idle' | 'create' | 'view' | 'edit'
type ViewMode = 'timeline' | 'list' | 'table'

interface TrackGesture {
  laneId: string | null
  left: number
  x0: number
  x1: number
  moved: boolean
}

interface ChipDrag {
  item: EffectiveEvent
  x: number
  y: number
  moved: boolean
}

/** Width of a point marker. A range can never be drawn narrower. */
const MARKER_PX = 28
/** Stands for scheduled events whose lane is unknown. */
const NONE_LANE = '__none'
/** Date fields are overridden together, so the start always carries its end and precision. */
const DATE_FIELDS: EventField[] = ['start', 'end', 'precision']

const label = useLabel()
const session = useSessionStore()
const toast = useToastStore()
const timelineLayout = useTimelineLayoutStore()
const dirtyStore = useDirtyStore()
const confirm = useConfirmStore()

const isGroup = computed(() => session.kind === 'group')
/** A project with a group attached: its own events are project-owned and inherited events can appear. */
const projectScope = computed(() => !isGroup.value && session.info?.groupStatus === 'attached')
const legend = computed(() => legendOrigins(projectScope.value))
const pageTitle = computed(() => (isGroup.value ? label('群組時間軸', 'Group timeline') : label('時間軸', 'Timeline')))

const events = ref<EffectiveEvent[]>([])
const lanes = ref<Lane[]>([])
const entries = ref<{ id: string; name: string; typeId: string }[]>([])
const scenes = ref<{ id: string; title: string }[]>([])
const loaded = ref(false)

const selectedId = ref<string | null>(null)
const mode = ref<PanelMode>('idle')
const draft = ref<EventDraft>(emptyDraft())
const snapshot = ref('')
const invalidField = ref<string | null>(null)
const newLaneName = ref('')
const renameInvalidId = ref<string | null>(null)
/** The lane form and the event panel share the inspector, so at most one is open. */
const laneFormOpen = ref(false)
const laneNameInvalid = ref(false)
/** Visible left edge in axis years. Null opens the axis at its first event. */
const viewStart = ref<number | null>(null)
const viewportEl = ref<HTMLElement | null>(null)
const viewportPx = ref(0)
const scale = ref<Scale>('year')
const zoomIndex = ref(ZOOM_LEVELS.indexOf(1))
const zoom = computed(() => ZOOM_LEVELS[zoomIndex.value])
const tickPx = computed(() => TICK_PX * zoom.value)
const view = ref<ViewMode>('timeline')
const sort = ref<SortKey>('date')
const hiddenLanes = ref<string[]>([])
const gesture = ref<TrackGesture | null>(null)
const chipDrag = ref<ChipDrag | null>(null)
const chipDragged = ref(false)
const mainEl = ref<HTMLElement | null>(null)
const drag = ref<DragState | null>(null)
const dragClickSuppressed = ref(false)
/** One write per event at a time. A second drag or step on a busy event waits for the first to reload. */
const writes = createKeyedGate()
const announcement = ref('')

const viewOptions = computed<ViewBarOption[]>(() => [
  { value: 'timeline', label: label('時間軸', 'Timeline'), icon: 'columns' },
  { value: 'list', label: label('清單', 'List'), icon: 'list' },
  { value: 'table', label: label('表格', 'Table'), icon: 'table' },
])

const sortOptions = computed<ViewBarOption[]>(() => [
  { value: 'date', label: label('日期', 'Date') },
  { value: 'title', label: label('標題', 'Title') },
  { value: 'created', label: label('建立順序', 'Created') },
])

const selected = computed(() => events.value.find((e) => e.event.id === selectedId.value) ?? null)
/** The same-lane events either side of the selection. Both are null until an event is selected. */
const neighbors = computed(() => laneNeighbors(events.value, selectedId.value ?? '', (laneId) => hiddenLanes.value.includes(laneKeyOf(laneId))))
const laneNavHint = computed(() => (selected.value ? '' : labelNow('先選取一個事件', 'Select an event first')))
const layout = computed(() =>
  buildLayout(events.value, lanes.value, scale.value, zoom.value, { start: viewStart.value, years: viewportPx.value / (pxPerYear(scale.value) * zoom.value) }, timelineLayout.rowPitch),
)
const axisSpan = computed<AxisSpan>(() => ({
  from: layout.value.from,
  to: layout.value.to,
  viewYears: viewportPx.value / layout.value.pxPerYear,
}))
const windowStart = computed(() => clampStart(viewStart.value ?? layout.value.from, axisSpan.value))
const trackTransform = computed(() => `translateX(${-(windowStart.value - layout.value.from) * layout.value.pxPerYear}px)`)
/** Only the ticks near the window are drawn, since a day or hour axis holds far more ticks than fit. */
const visibleTicks = computed(() => {
  const edge = 1 / ticksPerYear(scale.value)
  const lo = windowStart.value - edge
  const hi = windowStart.value + axisSpan.value.viewYears + edge
  return layout.value.ticks.filter((t) => t.position >= lo && t.position <= hi)
})
const unscheduledAll = computed(() => events.value.filter((e) => e.event.start === null))
const unscheduled = computed(() => sortEvents(unscheduledAll.value, sort.value))
const panelOpen = computed(() => mode.value !== 'idle')
const formMode = computed<EventFormMode>(() => (mode.value === 'idle' ? 'view' : mode.value))
const inherited = computed(() => mode.value !== 'create' && selected.value !== null && selected.value.source !== 'own')
/** The event's location is the only database entry it references, so it is what 「在設定庫開啟」 opens. */
const openInDb = computed(() => {
  const id = selected.value?.event.locationEntryId
  const entry = id ? entries.value.find((e) => e.id === id) : undefined
  if (!entry) return null
  return `${isGroup.value ? '/group/db' : '/db'}/${entry.typeId}/${entry.id}`
})
const canDelete = computed(() => mode.value === 'view' && selected.value?.source === 'own')
const overridden = computed<EventField[]>(() => (selected.value?.overriddenFields ?? []) as EventField[])
const isDirty = computed(
  () => (mode.value === 'create' || mode.value === 'edit') && JSON.stringify(draft.value) !== snapshot.value,
)

const knownLaneIds = computed(() => new Set(lanes.value.map((lane) => lane.id)))
/** The lane key a scheduled event lands on. Unknown lanes fall into the none lane, as the layout does. */
function laneKeyOf(laneId: string | null): string {
  return laneId !== null && knownLaneIds.value.has(laneId) ? laneId : NONE_LANE
}
const visibleLanes = computed(() => layout.value.lanes.filter((lane) => !hiddenLanes.value.includes(laneKeyOf(lane.laneId))))
const laneOptions = computed<LaneOption[]>(() => {
  const options: LaneOption[] = lanes.value.map((lane) => ({ key: lane.id, name: lane.name, origin: lane.origin }))
  if (layout.value.lanes.some((lane) => lane.laneId === null)) {
    options.push({ key: NONE_LANE, name: label('未分軌', 'No lane'), origin: 'none' })
  }
  return options
})
const listItems = computed(() =>
  sortEvents(
    events.value.filter((e) => !hiddenLanes.value.includes(laneKeyOf(e.event.laneId))),
    sort.value,
  ),
)
function originOfItem(item: EffectiveEvent): Origin | null {
  return originOf(item.source, projectScope.value)
}
const caption = computed(() => {
  const parts = [
    label(
      `${events.value.length} 事件 · ${unscheduledAll.value.length} 未排程`,
      `${events.value.length} events · ${unscheduledAll.value.length} unscheduled`,
    ),
  ]
  if (selected.value) {
    parts.push(
      label(
        `已選 ${selected.value.event.title} · ${unitName(scale.value)[0]}刻度`,
        `Selected ${selected.value.event.title} · ${unitName(scale.value)[1]} scale`,
      ),
    )
  }
  return parts.join(' · ')
})

const ghost = computed(() => {
  const g = gesture.value
  if (!g?.moved) return null
  const range = rangeOf(positionAt(g.x0), positionAt(g.x1), scale.value)
  if (range.units === 0) return null
  return {
    laneId: g.laneId,
    left: (ordinal(range.start) - layout.value.from) * layout.value.pxPerYear,
    width: range.units * tickPx.value,
    units: range.units,
  }
})

/** The open form's draft, drawn on its lane. Null unless an event is being created or edited, or its schedule is not yet valid. */
const draftGhost = computed(() =>
  mode.value === 'create' || mode.value === 'edit'
    ? ghostSpan(draft.value, lanes.value, scale.value, zoom.value, windowStart.value, axisSpan.value.viewYears)
    : null,
)
const draftTitle = computed(() => draft.value.title.trim() || label('新事件', 'New event'))

const dragAxis = computed<DragAxis>(() => ({ from: layout.value.from, pxPerYear: layout.value.pxPerYear, scale: scale.value }))
/** What releasing now would save, and why it would not. Null until the pointer passes the threshold. */
const dragPreview = computed(() => {
  const state = drag.value
  const item = state && events.value.find((e) => e.event.id === state.eventId)
  if (!state?.moved || !item) return null
  const result = dragResult(state, dragAxis.value)
  return { result, title: item.event.title, issue: saveIssue(item, result.span, result.laneId, savePrecision(result, item.event.precision, scale.value)) }
})
const dragTip = computed(() => (dragPreview.value ? label(...describeSpan(dragPreview.value.result.span, scale.value)) : ''))

const guard = useUnsavedGuard('timeline', {
  save: async () => {
    if (!(await submit())) throw new Error('timeline draft is invalid')
  },
  discard: () => closePanel(),
})
watch(isDirty, (dirty) => (dirty ? guard.markDirty() : guard.markClean()))

function laneName(laneId: string | null): string {
  if (laneId === null) return label('未分軌', 'No lane')
  return lanes.value.find((lane) => lane.id === laneId)?.name ?? ''
}

/** The reason a span cannot be saved, or null. Range and draft rules both apply. */
function saveIssue(item: EffectiveEvent, span: Span, laneId: string | null, precision: Precision): { zh: string; en: string } | null {
  return rangeIssue(span) ?? draftIssue(draftForSpan(item.event, span, laneId, precision))
}

function spanStyle(span: Span): { left: string; width: string } {
  const { from, pxPerYear: px } = layout.value
  const left = (ordinal(span.start) - from) * px
  const width = span.end ? Math.max(MARKER_PX, (ordinal(span.end) - ordinal(span.start)) * px) : MARKER_PX
  return { left: `${left}px`, width: `${width}px` }
}

/** Shows the wait message and reports true while the event has a write in flight. */
function waitIfSaving(id: string | null): boolean {
  if (id === null || !writes.busy(id)) return false
  toast.push(labelNow('請稍候，此事件正在儲存', 'Wait, this event is saving'), 'error')
  return true
}

/** Editing the same event in the open form blocks its drag until the form is saved or discarded. */
function formBlocks(id: string): boolean {
  return selectedId.value === id && isDirty.value
}

function isDragging(id: string): boolean {
  return drag.value?.moved === true && drag.value.eventId === id
}

/** While an event is edited, its ghost stands in for the chip, so the chip dims. */
function isShadowed(id: string): boolean {
  return draftGhost.value !== null && mode.value === 'edit' && selectedId.value === id
}

function isDragTarget(laneId: string | null): boolean {
  const state = drag.value
  return !!state && laneId !== null && dragPreview.value?.result.laneId === laneId && laneId !== state.originLaneId
}

function laneHitAt(y: number): LaneHit | null {
  const rects = Array.from(mainEl.value?.querySelectorAll<HTMLElement>('[data-lane-key]') ?? []).map((el): LaneRect => {
    const key = el.dataset.laneKey ?? NONE_LANE
    const { top, bottom } = el.getBoundingClientRect()
    return { laneId: key, own: lanes.value.some((lane) => lane.id === key && lane.origin === 'own'), top, bottom }
  })
  return hitLane(y, rects)
}

function laneMarkOf(laneId: string | null): LaneMark {
  return laneMark(laneIsGroup(laneId) ? 'group' : 'own')
}

function laneIsGroup(laneId: string | null): boolean {
  return laneId !== null && lanes.value.find((lane) => lane.id === laneId)?.origin === 'group'
}

function positionAt(x: number): number {
  return layout.value.from + x / layout.value.pxPerYear
}

function changeZoom(step: -1 | 1) {
  zoomIndex.value = Math.min(ZOOM_LEVELS.length - 1, Math.max(0, zoomIndex.value + step))
}

/** Moves the window by scale units. Infinite steps jump to the axis start or end. */
function scrollBy(units: number) {
  viewStart.value = stepStart(windowStart.value, units, scale.value, axisSpan.value)
}

/** Scrolls the window so a scheduled event sits near its centre. Unscheduled events have no place on the axis. */
function revealEvent(item: EffectiveEvent) {
  if (item.event.start === null) return
  const target = ordinal(item.event.start) - axisSpan.value.viewYears / 2
  scrollBy(Math.round((target - windowStart.value) * ticksPerYear(scale.value)))
}

function canScrollBy(units: number): boolean {
  return stepStart(windowStart.value, units, scale.value, axisSpan.value) !== windowStart.value
}

let viewportObserver: ResizeObserver | null = null
watch(viewportEl, (el) => {
  viewportObserver?.disconnect()
  viewportObserver = null
  if (!el) return
  viewportPx.value = el.clientWidth
  if (typeof ResizeObserver === 'undefined') return
  viewportObserver = new ResizeObserver(() => {
    viewportPx.value = el.clientWidth
  })
  viewportObserver.observe(el)
})
/** Resizing keeps ew-resize across the whole page, even after the pointer leaves the handle. */
watch(
  () => drag.value?.kind,
  (kind) => document.body.classList.toggle('tlv-resizing', kind === 'start' || kind === 'end'),
)
onBeforeUnmount(() => {
  viewportObserver?.disconnect()
  document.body.classList.remove('tlv-resizing')
})

function scaleLabel(next: Scale): string {
  return label(...unitName(next))
}

function hintFor(units: number): string {
  const [zh, en] = unitName(scale.value)
  return label(`${units} ${zh}`, `${units} ${en}`)
}

function onScaleKey(event: KeyboardEvent) {
  const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
  if (!step) return
  event.preventDefault()
  scale.value = SCALES[(SCALES.indexOf(scale.value) + step + SCALES.length) % SCALES.length]
}

function setDraft(next: EventDraft) {
  draft.value = next
  snapshot.value = JSON.stringify(next)
  invalidField.value = null
}

function showView(item: EffectiveEvent) {
  selectedId.value = item.event.id
  mode.value = 'view'
  setDraft(draftFromEvent(item.event))
}

function closePanel() {
  selectedId.value = null
  mode.value = 'idle'
  invalidField.value = null
}

/** Resolves false when the user keeps a draft, whether the event form's or the lane name. Otherwise both close. */
async function leavePanel(): Promise<boolean> {
  const dirty = isDirty.value || (laneFormOpen.value && newLaneName.value.trim() !== '')
  if (dirty && !(await dirtyStore.confirmDiscard())) return false
  closeLaneForm()
  return true
}

async function loadEvents(): Promise<void> {
  try {
    const [all, laneList] = await Promise.all([listEvents(null), listLanes()])
    events.value = all
    lanes.value = laneList
    loaded.value = true
  } catch (e) {
    toast.pushError(e, labelNow('時間軸載入失敗。', 'Could not load the timeline.'))
  }
}

async function loadPeople(): Promise<void> {
  try {
    entries.value = (await listEntries(null)).map((e) => ({ id: e.id, name: e.name, typeId: e.typeId }))
    if (!isGroup.value) {
      const nodes = await getManuscriptTree()
      scenes.value = nodes.filter((n) => n.kind === 'scene').map((n) => ({ id: n.id, title: n.title }))
    }
  } catch (e) {
    toast.pushError(e, labelNow('無法載入條目或稿件。', 'Could not load entries or scenes.'))
  }
}

/** After a write, reload and keep the selected event. Its draft follows the stored value only while viewing. */
async function afterWrite(reseed: boolean) {
  const id = selectedId.value
  await loadEvents()
  const item = id ? events.value.find((e) => e.event.id === id) : undefined
  if (!item) {
    closePanel()
    return
  }
  if (reseed || mode.value === 'view') showView(item)
}

function startCreate(next: EventDraft) {
  void (async () => {
    if (!(await leavePanel())) return
    selectedId.value = null
    mode.value = 'create'
    setDraft(next)
  })()
}

function openCreate() {
  startCreate(emptyDraft())
}

function selectFromList(item: EffectiveEvent) {
  openEvent(item)
  revealEvent(item)
}

function openEvent(item: EffectiveEvent) {
  void (async () => {
    if (item.event.id === selectedId.value && mode.value !== 'idle') return
    if (!(await leavePanel())) return
    showView(item)
  })()
}

async function cancel() {
  if (!(await leavePanel())) return
  if (mode.value === 'edit' && selected.value) showView(selected.value)
  else closePanel()
}

function startEdit() {
  if (selected.value) mode.value = 'edit'
}

/** Validates, then writes. Resolves false when nothing was saved. */
async function submit(): Promise<boolean> {
  if (waitIfSaving(selectedId.value)) return false
  const issue = draftIssue(draft.value)
  if (issue) {
    invalidField.value = issue.field
    toast.push(labelNow(issue.zh, issue.en), 'error')
    return false
  }
  invalidField.value = null
  const input = toInput(draft.value)
  try {
    if (mode.value === 'create') {
      const created = await createEvent(input)
      await loadEvents()
      const item = events.value.find((e) => e.event.id === created.id)
      if (item) showView(item)
      else closePanel()
      return true
    }
    const current = selected.value
    if (mode.value === 'edit' && current) {
      const plan = planSave(current, input)
      if (plan.kind === 'update') await updateEvent(plan.id, input)
      else await writeOverrides(plan)
      await afterWrite(true)
    }
    return true
  } catch (e) {
    toast.pushError(e)
    await loadEvents()
    return false
  }
}

async function removeSelected() {
  const item = selected.value
  if (!item || item.source !== 'own') return
  const ok = await confirm.ask({
    title: labelNow('刪除事件', 'Delete event'),
    text: labelNow(`刪除「${item.event.title}」？此操作無法復原。`, `Delete "${item.event.title}"? This cannot be undone.`),
    confirmLabel: labelNow('刪除', 'Delete'),
    danger: true,
  })
  if (!ok) return
  try {
    await deleteEvent(item.event.id)
    closePanel()
    await loadEvents()
  } catch (e) {
    toast.pushError(e)
    await loadEvents()
  }
}

function fieldsOf(field: EventField): EventField[] {
  return field === 'start' ? DATE_FIELDS : [field]
}

/** Saves an inherited event's plan in one call. A plan with nothing to set or clear writes nothing. */
async function writeOverrides(plan: OverridePlan) {
  if (Object.keys(plan.set).length + plan.clear.length === 0) return
  await applyEventOverrides(plan.groupEventId, plan.set, plan.clear)
}

async function overrideField(field: EventField) {
  const item = selected.value
  if (!item || waitIfSaving(item.event.id)) return
  try {
    const set = Object.fromEntries(fieldsOf(field).map((f) => [f, item.event[f]]))
    await applyEventOverrides(item.event.id, set, [])
    await afterWrite(false)
  } catch (e) {
    toast.pushError(e)
    await loadEvents()
  }
}

async function revertField(field: EventField) {
  const item = selected.value
  if (!item || waitIfSaving(item.event.id)) return
  try {
    await applyEventOverrides(item.event.id, {}, fieldsOf(field))
    await afterWrite(true)
  } catch (e) {
    toast.pushError(e)
    await loadEvents()
  }
}

/** Opening the lane form first settles the event panel, so an unsaved event asks before it is dropped. */
async function openLaneForm() {
  if (!(await leavePanel())) return
  laneFormOpen.value = true
}

async function cancelLaneForm() {
  await leavePanel()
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
  if (isLaneNameTaken(name, lanes.value)) {
    laneNameInvalid.value = true
    toast.push(labelNow('軌道名稱已存在', 'Lane name already exists'), 'error')
    return
  }
  try {
    await createLane(name)
    closeLaneForm()
    lanes.value = await listLanes()
  } catch (e) {
    toast.pushError(e)
  }
}

function toggleLane(key: string) {
  hiddenLanes.value = hiddenLanes.value.includes(key)
    ? hiddenLanes.value.filter((k) => k !== key)
    : [...hiddenLanes.value, key]
}

async function renameLaneTo(id: string, name: string) {
  const next = name.trim()
  renameInvalidId.value = null
  if (isLaneNameTaken(next, lanes.value, id)) {
    renameInvalidId.value = id
    toast.push(labelNow('軌道名稱已存在', 'Lane name already exists'), 'error')
    return
  }
  if (!next) {
    toast.push(labelNow('軌道名稱不可為空', 'Lane name is required'), 'error')
    await loadEvents()
    return
  }
  try {
    await renameLane(id, next)
    await loadEvents()
  } catch (e) {
    toast.pushError(e)
    await loadEvents()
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
    hiddenLanes.value = hiddenLanes.value.filter((k) => k !== id)
  } catch (e) {
    toast.pushError(e)
  }
  await loadEvents()
}

/** Reorders the project's own lanes. Group lanes keep their place after them. */
async function moveLane(id: string, delta: -1 | 1) {
  const ids = lanes.value.filter((lane) => lane.origin === 'own').map((lane) => lane.id)
  const from = ids.indexOf(id)
  const to = from + delta
  if (from < 0 || to < 0 || to >= ids.length) return
  ;[ids[from], ids[to]] = [ids[to], ids[from]]
  try {
    await reorderLanes(ids)
  } catch (e) {
    toast.pushError(e)
  }
  await loadEvents()
}

/** Opens the form with a start (and optional end) from the axis. Range and point creation both come through here. */
function createAt(start: EventDate, end: EventDate | null, laneId: string | null) {
  const next = emptyDraft(laneId)
  next.start = { ...start }
  next.end = end ? { ...end } : emptyDraft().start
  next.precision = precisionOf(scale.value)
  startCreate(next)
}

function onTrackDown(event: PointerEvent, laneId: string | null) {
  if (event.button !== 0 || laneIsGroup(laneId) || (event.target as HTMLElement).closest('.tlv__ev')) return
  const track = event.currentTarget as HTMLElement
  const left = track.getBoundingClientRect().left
  gesture.value = { laneId, left, x0: event.clientX - left, x1: event.clientX - left, moved: false }
  track.setPointerCapture(event.pointerId)
}

function onTrackMove(event: PointerEvent) {
  const g = gesture.value
  if (!g) return
  g.x1 = event.clientX - g.left
  if (Math.abs(g.x1 - g.x0) > DRAG_THRESHOLD_PX) g.moved = true
}

function onTrackUp() {
  const g = gesture.value
  gesture.value = null
  if (!g) return
  const range = rangeOf(positionAt(g.x0), positionAt(g.moved ? g.x1 : g.x0), scale.value)
  createAt(range.start, range.end, g.laneId)
}

function onChipDown(event: PointerEvent, item: EffectiveEvent) {
  chipDragged.value = false
  if (event.button !== 0) return
  chipDrag.value = { item, x: event.clientX, y: event.clientY, moved: false }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}

function onChipMove(event: PointerEvent) {
  const d = chipDrag.value
  if (!d) return
  if (Math.hypot(event.clientX - d.x, event.clientY - d.y) > DRAG_THRESHOLD_PX) {
    d.moved = true
    chipDragged.value = true
  }
}

function onChipUp(event: PointerEvent) {
  const d = chipDrag.value
  chipDrag.value = null
  if (d?.moved) void dropOnTrack(d.item, event.clientX, event.clientY)
}

function onChipClick(item: EffectiveEvent) {
  if (chipDragged.value) {
    chipDragged.value = false
    return
  }
  openEvent(item)
}

/** Schedules an unscheduled event on the lane and position under the pointer. Group lanes refuse. */
async function dropOnTrack(item: EffectiveEvent, clientX: number, clientY: number) {
  const hit = Array.from(mainEl.value?.querySelectorAll<HTMLElement>('[data-lane-key]') ?? []).find((track) => {
    const r = track.getBoundingClientRect()
    return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom
  })
  if (!hit) return
  const laneId = hit.dataset.laneKey === NONE_LANE ? null : (hit.dataset.laneKey ?? null)
  if (laneIsGroup(laneId)) {
    toast.push(labelNow('群組軌道唯讀', 'Group lanes are read-only'), 'error')
    return
  }
  const start = scheduleDate(positionAt(clientX - hit.getBoundingClientRect().left), scale.value)
  await schedule(item, start, laneId)
}

/** Own events are updated in place. Inherited events are scheduled by overriding the same fields the form would. */
async function schedule(item: EffectiveEvent, start: EventDate, laneId: string | null) {
  if (waitIfSaving(item.event.id)) return
  await writes.run(item.event.id, () => writeSchedule(item, start, laneId))
}

async function writeSchedule(item: EffectiveEvent, start: EventDate, laneId: string | null) {
  try {
    if (item.source === 'own') {
      const next = draftFromEvent(item.event)
      next.start = { ...start }
      next.end = emptyDraft().start
      next.precision = precisionOf(scale.value)
      next.laneId = laneId
      await updateEvent(item.event.id, toInput(next))
    } else {
      await applyEventOverrides(
        item.event.id,
        { start, end: null, precision: precisionOf(scale.value), laneId },
        [],
      )
    }
  } catch (e) {
    toast.pushError(e)
  }
  await loadEvents()
}

/** Starts a drag on an event body or one of its borders. Nothing is written until the pointer passes the threshold. */
function onEventDown(event: PointerEvent, item: EffectiveEvent, kind: DragKind) {
  const { start, end } = item.event
  if (event.button !== 0 || start === null) return
  if (waitIfSaving(item.event.id)) return
  dragClickSuppressed.value = false
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  drag.value = withKeepFine(beginDrag(item.event.id, kind, { start, end }, item.event.laneId, { x: event.clientX, y: event.clientY }), keepFineHeld(event))
  window.addEventListener('keydown', onDragKey, true)
  window.addEventListener('keyup', onDragKeyUp, true)
  window.addEventListener('blur', onDragBlur)
}

/** Losing focus can drop the keyup that releases keep-finer, so the held state resets here. */
function onDragBlur() {
  if (drag.value) drag.value = withKeepFine(drag.value, false)
}

/** Whether the keep-finer keybind is held in these modifier flags. Read live, so a rebind applies to the next move. */
function keepFineHeld(flags: ModifierState): boolean {
  return isKeybindHeld(useKeybindsStore().bindings[TIMELINE_KEEP_FINE].primary, flags)
}

function onDragMove(event: PointerEvent) {
  const state = drag.value
  if (!state) return
  const bounds = viewportEl.value?.getBoundingClientRect()
  const x = bounds ? clampToViewport(event.clientX, bounds.left, bounds.right) : event.clientX
  const point = { x, y: event.clientY }
  const next = withKeepFine(trackDrag(state, point, state.kind === 'move' ? laneHitAt(point.y) : null), keepFineHeld(event))
  if (next.moved && !state.moved && formBlocks(state.eventId)) {
    dragClickSuppressed.value = true
    endDrag()
    toast.push(labelNow('請先儲存或捨棄此事件的變更', 'Save or discard this event first'), 'error')
    return
  }
  drag.value = next
}

async function onDragUp(event: PointerEvent) {
  const current = drag.value
  if (!current) return
  const state = withKeepFine(current, keepFineHeld(event))
  endDrag()
  if (!state.moved) return
  dragClickSuppressed.value = true
  const hit = laneHitAt(event.clientY)
  if (state.kind === 'move' && hit && laneIsGroup(hit.laneId)) {
    toast.push(labelNow('群組軌道唯讀，事件留在原軌道', 'Group lanes are read-only, the event stays in its lane'), 'info')
  }
  const result = dragResult(state, dragAxis.value)
  const eventPrecision = events.value.find((e) => e.event.id === state.eventId)?.event.precision ?? null
  if (result.changed) await commitSpan(state.eventId, result.span, result.laneId, savePrecision(result, eventPrecision, scale.value))
}

function onDragCancel() {
  dragClickSuppressed.value = drag.value?.moved ?? false
  endDrag()
}

/** Esc restores the axis. Nothing was written during the drag, so ending it is the whole restore. Other keys update the keep-finer flag. */
function onDragKey(event: KeyboardEvent) {
  if (!drag.value) return
  if (event.key !== 'Escape') return onDragKeyUp(event)
  event.preventDefault()
  event.stopPropagation()
  onDragCancel()
}

function onDragKeyUp(event: KeyboardEvent) {
  if (drag.value) drag.value = withKeepFine(drag.value, keepFineHeld(event))
}

function endDrag() {
  drag.value = null
  window.removeEventListener('keydown', onDragKey, true)
  window.removeEventListener('keyup', onDragKeyUp, true)
  window.removeEventListener('blur', onDragBlur)
}

function onEventClick(item: EffectiveEvent) {
  if (dragClickSuppressed.value) {
    dragClickSuppressed.value = false
    return
  }
  openEvent(item)
}

function onEventKey(event: KeyboardEvent, item: EffectiveEvent) {
  const action = keyboardAction(event.key, event.altKey, event.shiftKey)
  if (!action) return
  event.preventDefault()
  void moveByKey(item, action)
}

/** Keeps keyboard focus on an event after its write re-renders it in another lane or position. */
async function focusEvent(id: string) {
  await nextTick()
  Array.from(mainEl.value?.querySelectorAll<HTMLElement>('[data-event-id]') ?? [])
    .find((el) => el.dataset.eventId === id)
    ?.focus()
}

/** Alt+arrow steps: move, end resize or lane change. The same save path as a drag. */
async function moveByKey(item: EffectiveEvent, action: KeyboardAction) {
  const { start, end, laneId } = item.event
  if (start === null) return
  if (action.kind === 'lane') {
    const next = adjacentOwnLane(visibleOwnLaneIds(), laneId, action.delta)
    const precision = keptPrecision(item.event.precision, start, scale.value)
    if (next !== null && (await commitSpan(item.event.id, { start, end }, next, precision))) await focusEvent(item.event.id)
    return
  }
  const span = keyboardSpan(action.kind, { start, end }, action.units, scale.value)
  const precision = keptPrecision(item.event.precision, span.start, scale.value)
  if (!sameSpan(span, { start, end }) && (await commitSpan(item.event.id, span, laneId, precision))) await focusEvent(item.event.id)
}

function visibleOwnLaneIds(): string[] {
  return lanes.value.filter((lane) => lane.origin === 'own' && !hiddenLanes.value.includes(lane.id)).map((lane) => lane.id)
}

/** Validates, writes and reloads. Own events update in place. Inherited events override the changed fields. Resolves true when written. */
async function commitSpan(id: string, span: Span, laneId: string | null, precision: Precision): Promise<boolean> {
  if (waitIfSaving(id)) return false
  return (await writes.run(id, () => writeSpan(id, span, laneId, precision))) === true
}

async function writeSpan(id: string, span: Span, laneId: string | null, precision: Precision): Promise<boolean> {
  const item = events.value.find((e) => e.event.id === id)
  if (!item) return false
  if (formBlocks(id)) {
    toast.push(labelNow('請先儲存或捨棄此事件的變更', 'Save or discard this event first'), 'error')
    return false
  }
  const issue = saveIssue(item, span, laneId, precision)
  if (issue) {
    toast.push(labelNow(issue.zh, issue.en), 'error')
    return false
  }
  try {
    const input = toInput(draftForSpan(item.event, span, laneId, precision))
    const plan = planDragSave(item, input)
    if (plan.kind === 'update') await updateEvent(plan.id, input)
    else await writeOverrides(plan)
  } catch (e) {
    toast.pushError(e)
    await loadEvents()
    return false
  }
  await loadEvents()
  refreshSelected(id)
  const [zh, en] = describeSpan(span, scale.value)
  announcement.value = label(`已更新 ${zh}`, `Updated ${en}`)
  return true
}

/** Keeps the open panel on the event after a write, so it shows the stored dates. */
function refreshSelected(id: string) {
  if (selectedId.value !== id) return
  const item = events.value.find((e) => e.event.id === id)
  if (item) showView(item)
  else closePanel()
}

onBeforeUnmount(endDrag)

/** Changing the scale, the zoom or the window mid-drag cancels it. The preview no longer matches the axis, so nothing is written. */
watch([scale, zoomIndex, viewStart], () => {
  if (!drag.value) return
  dragClickSuppressed.value = drag.value.moved
  endDrag()
})

onMounted(async () => {
  await Promise.all([loadEvents(), loadPeople()])
})
</script>

<template>
  <section class="tlv" :class="{ 'tlv--dragging': drag?.moved }" :aria-label="pageTitle">
    <p class="tlv__sr" aria-live="polite">{{ announcement }}</p>
    <div class="tlv__head">
    <header class="tlv__bar">
        <h1 class="tlv__title">{{ pageTitle }}</h1>
        <div class="tlv__scale" role="radiogroup" :aria-label="label('刻度', 'Scale')">
          <button
            v-for="s in SCALES"
            :key="s"
            type="button"
            role="radio"
            class="tlv__scale-btn"
            :aria-checked="scale === s"
            :tabindex="scale === s ? 0 : -1"
            @click="scale = s"
            @keydown="onScaleKey"
          >{{ scaleLabel(s) }}</button>
        </div>
        <span class="tlv__spacer" />
        <div class="tlv__zoom" role="group" :aria-label="label('縮放', 'Zoom')">
          <button
            type="button"
            class="nl-btn nl-btn--sm nl-btn--ghost"
            :disabled="zoomIndex === 0"
            :aria-label="label('縮小', 'Zoom out')"
            @click="changeZoom(-1)"
          ><ZoomOut :size="14" aria-hidden="true" /></button>
          <span class="tlv__zoom-value">{{ Math.round(zoom * 100) }}%</span>
          <button
            type="button"
            class="nl-btn nl-btn--sm nl-btn--ghost"
            :disabled="zoomIndex === ZOOM_LEVELS.length - 1"
            :aria-label="label('放大', 'Zoom in')"
            @click="changeZoom(1)"
          ><ZoomIn :size="14" aria-hidden="true" /></button>
        </div>
        <ViewBar
          :sort-options="sortOptions"
          :sort="sort"
          :view-options="viewOptions"
          :view="view"
          @update:sort="sort = $event as SortKey"
          @update:view="view = $event as ViewMode"
        />
        <LaneMenu
          v-if="laneOptions.length"
          :lanes="laneOptions"
          :hidden="hiddenLanes"
          @toggle="toggleLane"
          :invalid-key="renameInvalidId"
          @rename="renameLaneTo"
          @remove="removeLane"
          @move="moveLane"
        />
        <button
          type="button"
          class="nl-btn nl-btn--sm nl-btn--secondary"
          :aria-expanded="laneFormOpen"
          @click="openLaneForm"
        >{{ label('新增軌道', 'Add lane') }}</button>
        <button
          type="button"
          class="nl-btn nl-btn--sm tlv__new"
          :class="panelOpen || laneFormOpen ? 'nl-btn--secondary' : 'nl-btn--primary'"
          @click="openCreate"
        >{{ label('新增事件', 'New event') }}</button>
      </header>
      <div v-if="legend.length" class="tlv__legend">
        <TimelineLegend :origins="legend" />
      </div>
    </div>

    <div class="tlv__body">

      <div ref="mainEl" class="tlv__main">
        <p v-if="loaded && events.length === 0" class="tlv__empty">
          {{ label('尚無事件。按「新增事件」建立第一個事件。', 'No events yet. Use "New event" to add the first one.') }}
        </p>

        <div v-if="view === 'timeline' && (events.length || lanes.length)" class="tlv__scroll">
          <div class="tlv__row tlv__row--axis">
            <div class="tlv__name tlv__nav">
              <button
                type="button"
                class="nl-btn nl-btn--sm nl-btn--ghost"
                :disabled="!canScrollBy(-Infinity)"
                :aria-label="label('捲到開頭', 'Scroll to start')"
                @click="scrollBy(-Infinity)"
              ><ChevronFirst :size="14" aria-hidden="true" /></button>
              <button
                type="button"
                class="nl-btn nl-btn--sm nl-btn--ghost"
                :disabled="!neighbors.previous"
                :aria-label="label('上一個同軌事件', 'Previous event on this lane')"
                :title="laneNavHint || label('上一個同軌事件', 'Previous event on this lane')"
                @click="neighbors.previous && selectFromList(neighbors.previous)"
              ><SkipBack :size="14" aria-hidden="true" /></button>
              <button
                type="button"
                class="nl-btn nl-btn--sm nl-btn--ghost"
                :disabled="!canScrollBy(-1)"
                :aria-label="label(`往前 1 ${unitName(scale)[0]}`, `Back 1 ${unitName(scale)[1]}`)"
                @click="scrollBy(-1)"
              ><ChevronLeft :size="14" aria-hidden="true" /></button>
            </div>
            <div ref="viewportEl" class="tlv__viewport">
              <div class="tlv__track tlv__track--axis" :style="{ width: `${layout.width}px`, transform: trackTransform }">
                <span
                  v-for="t in visibleTicks"
                  :key="t.label"
                  class="tlv__tick"
                  :style="{ left: `${(t.position - layout.from) * layout.pxPerYear}px` }"
                >{{ t.label }}</span>
              </div>
            </div>
            <div class="tlv__nav tlv__nav--end">
              <button
                type="button"
                class="nl-btn nl-btn--sm nl-btn--ghost"
                :disabled="!canScrollBy(1)"
                :aria-label="label(`往後 1 ${unitName(scale)[0]}`, `Forward 1 ${unitName(scale)[1]}`)"
                @click="scrollBy(1)"
              ><ChevronRight :size="14" aria-hidden="true" /></button>
              <button
                type="button"
                class="nl-btn nl-btn--sm nl-btn--ghost"
                :disabled="!neighbors.next"
                :aria-label="label('下一個同軌事件', 'Next event on this lane')"
                :title="laneNavHint || label('下一個同軌事件', 'Next event on this lane')"
                @click="neighbors.next && selectFromList(neighbors.next)"
              ><SkipForward :size="14" aria-hidden="true" /></button>
              <button
                type="button"
                class="nl-btn nl-btn--sm nl-btn--ghost"
                :disabled="!canScrollBy(Infinity)"
                :aria-label="label('捲到結尾', 'Scroll to end')"
                @click="scrollBy(Infinity)"
              ><ChevronLast :size="14" aria-hidden="true" /></button>
            </div>
          </div>

          <div v-for="lane in visibleLanes" :key="lane.laneId ?? 'none'" class="tlv__row">
            <div class="tlv__name">
              <span
                class="tlv__lane-mark"
                :class="`tlv__lane-mark--${laneMarkOf(lane.laneId).shape}`"
                :style="{ '--lane-token': laneMarkOf(lane.laneId).token }"
                aria-hidden="true"
              />
              {{ laneName(lane.laneId) }}
              <span v-if="laneIsGroup(lane.laneId)" class="tlv__origin">{{ label('↓ 群組', '↓ Group') }}</span>
            </div>
            <div class="tlv__viewport">
            <div
              class="tlv__track"
              :data-lane-key="laneKeyOf(lane.laneId)"
              :class="{ 'tlv__track--target': isDragTarget(lane.laneId) }"
              :style="{ width: `${layout.width}px`, height: `${lane.height + 8}px`, backgroundSize: `${tickPx}px 100%`, transform: trackTransform }"
              @pointerdown="onTrackDown($event, lane.laneId)"
              @pointermove="onTrackMove"
              @pointerup="onTrackUp"
              @pointercancel="gesture = null"
            >
              <div
                v-if="ghost && ghost.laneId === lane.laneId"
                class="tlv__ghost"
                :style="{ left: `${ghost.left}px`, width: `${ghost.width}px` }"
              ><span class="tlv__hint">{{ hintFor(ghost.units) }}</span></div>
              <div
                v-if="dragPreview && dragPreview.result.laneId === lane.laneId"
                class="tlv__ghost tlv__ghost--move"
                :class="{ 'tlv__ghost--invalid': dragPreview.issue }"
                :style="spanStyle(dragPreview.result.span)"
              ><span class="tlv__ghost-title">{{ dragPreview.title }}</span></div>
              <button
                v-for="item in lane.items"
                :key="item.event.event.id"
                type="button"
                class="nl-ev tlv__ev"
                :class="{
                  'nl-ev--range': item.event.event.end,
                  'tlv__ev--point': !item.event.event.end,
                  'tlv__ev--ghosted': isDragging(item.event.event.id) || isShadowed(item.event.event.id),
                }"
                :style="{
                  left: `${item.x}px`,
                  top: `${lane.rowTops[item.row]! + 4}px`,
                  width: item.event.event.end ? `${item.width}px` : undefined,
                }"
                :aria-pressed="item.event.event.id === selectedId"
                :title="item.event.event.title"
                :data-event-id="item.event.event.id"
                @pointerdown="onEventDown($event, item.event, 'move')"
                @pointermove="onDragMove"
                @pointerup="onDragUp"
                @pointercancel="onDragCancel"
                @click="onEventClick(item.event)"
                @keydown="onEventKey($event, item.event)"
              >
                <span v-if="!item.event.event.end" class="tlv__mark" aria-hidden="true" />
                <span
                  class="tlv__handle tlv__handle--start"
                  aria-hidden="true"
                  @pointerdown.stop="onEventDown($event, item.event, 'start')"
                />
                <span
                  class="tlv__handle tlv__handle--end"
                  aria-hidden="true"
                  @pointerdown.stop="onEventDown($event, item.event, 'end')"
                />
                <span class="tlv__text">{{ item.event.event.title }}</span>
                <span v-if="originOfItem(item.event)" class="tlv__origin"><TimelineOrigin :origin="originOfItem(item.event)!" /></span>
                <span class="tlv__sr">
                  {{ item.event.event.start ? formatDate(item.event.event.start, item.event.event.precision) : '' }}
                </span>
              </button>
            </div>
              <div
                v-if="draftGhost && draftGhost.laneId === lane.laneId"
                class="tlv__draft"
                :class="`tlv__draft--${draftGhost.kind}`"
                :style="{ left: `${draftGhost.left}px`, width: `${draftGhost.width}px` }"
              ><span class="tlv__draft-title">{{ draftTitle }}</span></div>
              <span
                v-if="draftGhost && draftGhost.laneId === lane.laneId && draftGhost.outside === 'left'"
                class="tlv__draft-edge tlv__draft-edge--left"
                role="img"
                :aria-label="label('預覽在左側', 'Preview on the left')"
              ><ChevronLeft :size="14" aria-hidden="true" /></span>
              <span
                v-if="draftGhost && draftGhost.laneId === lane.laneId && draftGhost.outside === 'right'"
                class="tlv__draft-edge tlv__draft-edge--right"
                role="img"
                :aria-label="label('預覽在右側', 'Preview on the right')"
              ><ChevronRight :size="14" aria-hidden="true" /></span>
            </div>
            <div class="tlv__pad" aria-hidden="true" />
          </div>
        </div>

        <TimelineEventList
          v-else-if="events.length"
          :items="listItems"
          :mode="view === 'table' ? 'table' : 'list'"
          :lanes="lanes"
          :selected-id="selectedId"
          :project-scope="projectScope"
          @select="openEvent"
        />

        <section v-if="unscheduledAll.length" class="tlv__tray" :aria-label="label('未排程事件', 'Unscheduled events')">
          <div class="tlv__tray-head">
            <h2 class="tlv__tray-title">
              {{ label('未排程事件', 'Unscheduled') }}
              <span class="tlv__count">{{ unscheduledAll.length }}</span>
            </h2>
            <span class="tlv__tray-hint">{{ label('拖到軌道上即可排程', 'Drag onto a lane to schedule') }}</span>
          </div>
          <ul class="tlv__tray-list">
            <li v-for="item in unscheduled" :key="item.event.id">
              <button
                type="button"
                class="nl-tag"
                :aria-pressed="item.event.id === selectedId"
                @pointerdown="onChipDown($event, item)"
                @pointermove="onChipMove"
                @pointerup="onChipUp"
                @pointercancel="chipDrag = null"
                @click="onChipClick(item)"
              >{{ item.event.title }}<span v-if="originOfItem(item)" class="tlv__origin"><TimelineOrigin :origin="originOfItem(item)!" /></span></button>
            </li>
          </ul>
        </section>

        <p class="tlv__caption">{{ caption }}</p>
        <div
          v-if="dragPreview && drag"
          class="tlv__drag-tip"
          aria-hidden="true"
          :style="{ left: `${drag.x + 14}px`, top: `${drag.y - 34}px` }"
        >{{ dragTip }}</div>
      </div>

    </div>
  </section>

  <Teleport defer to="#shell-sidebar">
    <TimelineEventSidebar
      :events="events"
      :lanes="lanes"
      :project-scope="projectScope"
      :selected-id="selectedId"
      @select="selectFromList"
    />
  </Teleport>

  <Teleport defer to="#shell-inspector">
    <section v-if="panelOpen || laneFormOpen" class="tlv__inspector" :aria-label="label('時間軸面板', 'Timeline panel')">
      <form
        v-if="laneFormOpen"
        class="tlv__lane-add"
        :aria-label="label('新增軌道', 'Add lane')"
        @submit.prevent="addLane"
        @keydown.esc.prevent="cancelLaneForm"
      >
        <label class="tlv__lane-field">
          <span>{{ label('名稱', 'Name') }}</span>
          <input
            v-model="newLaneName"
            class="nl-input"
            type="text"
            :aria-invalid="laneNameInvalid ? 'true' : undefined"
            @input="laneNameInvalid = false"
          />
        </label>
        <div class="tlv__lane-actions">
          <button type="button" class="nl-btn nl-btn--sm nl-btn--secondary" @click="cancelLaneForm">{{ label('取消', 'Cancel') }}</button>
          <button type="submit" class="nl-btn nl-btn--sm nl-btn--primary">{{ label('儲存', 'Save') }}</button>
        </div>
      </form>
      <template v-else>
        <TimelineEventForm
          :draft="draft"
          :mode="formMode"
          :lanes="lanes"
          :entries="entries"
          :scenes="scenes"
          :show-scene="!isGroup"
          :inherited="inherited"
          :overridden="overridden"
          :invalid-field="invalidField"
          :deletable="canDelete"
          @submit="submit"
          @cancel="cancel"
          @edit="startEdit"
          @delete="removeSelected"
          @override="overrideField"
          @revert="revertField"
        />
        <RouterLink v-if="openInDb && formMode === 'view'" class="tlv__open" :to="openInDb">
          {{ isGroup ? label('在群組設定庫開啟', 'Open in group database') : label('在設定庫開啟', 'Open in database') }}
        </RouterLink>
      </template>
    </section>
    <p v-else class="tlv__panel-hint">
      {{ label('選取一個事件，或按「新增事件」/「新增軌道」', 'Select an event, or use "New event" or "Add lane"') }}
    </p>
  </Teleport>
</template>

<style scoped>
.tlv { display: grid; grid-template-rows: auto minmax(0, 1fr); height: 100%; min-height: 0; }
.tlv__head { border-bottom: 1px solid var(--border); }
.tlv__bar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2) var(--space-3); padding: var(--space-3) var(--space-4); }
.tlv__bar > .nl-btn { flex: none; }
.tlv__legend { padding: 0 var(--space-4) var(--space-2); }
.tlv__title { flex: none; margin: 0; font-size: 16px; font-weight: 600; color: var(--ink); white-space: nowrap; }
.tlv__spacer { flex: 1 1 0; min-width: 0; }
.tlv__scale, .tlv__zoom { flex: none; }
.tlv__panel-hint { margin: 0; padding: var(--space-4); color: var(--ink-muted); font-size: 13px; }
.tlv__zoom { display: inline-flex; align-items: center; gap: 2px; }
.tlv__zoom-value { min-width: 40px; color: var(--ink-muted); font-family: var(--font-mono); font-size: 11px; text-align: center; font-variant-numeric: tabular-nums; }
.tlv__scale { display: inline-flex; gap: 2px; padding: 2px; border: 1px solid var(--border); border-radius: var(--radius-full); background: var(--surface-0); }
.tlv__scale-btn { height: 28px; padding: 0 10px; border: 0; border-radius: var(--radius-full); background: transparent; color: var(--ink-muted); font: inherit; font-size: 13px; font-weight: 500; }
.tlv__scale-btn[aria-checked="true"] { background: var(--surface-2); color: var(--ink); box-shadow: var(--shadow-sm); }
.tlv__body { display: grid; grid-template-columns: minmax(0, 1fr); min-height: 0; }
.tlv__main { min-width: 0; min-height: 0; overflow: auto; padding: var(--space-3) var(--space-4); }
.tlv__inspector { min-width: 0; padding: var(--space-4); overflow: auto; }
.tlv__empty { margin: var(--space-4) 0; color: var(--ink-muted); font-size: 13px; }
.tlv__scroll { min-width: 0; }
.tlv__row { display: grid; grid-template-columns: 160px minmax(0, 1fr) 96px; align-items: stretch; border-bottom: 1px solid var(--border); }
.tlv__viewport { position: relative; min-width: 0; overflow: hidden; }
.tlv__nav { display: flex; align-items: center; gap: 2px; padding-top: 4px; }
.tlv__nav--end { padding-left: 0; }
.tlv__row--axis > .tlv__nav { height: 28px; padding-top: 4px; padding-bottom: var(--space-2); }
.tlv__row--axis > .tlv__nav--end { padding-right: var(--space-3); }
.tlv__row--axis { border-bottom-color: var(--border-strong); }
.tlv__name { display: flex; align-items: center; gap: 8px; padding: 8px 12px 0 0; color: var(--ink); font-size: 13px; line-height: 18px; }
.tlv__lane-mark { flex: none; width: 12px; height: 12px; background: var(--lane-token); }
.tlv__lane-mark--dot { border-radius: 50%; }
.tlv__lane-mark--folder { background: transparent; border: 1.5px solid var(--lane-token); border-radius: 2px; }
.tlv__track { position: relative; background-image: linear-gradient(to right, var(--border) 1px, transparent 1px); background-size: 120px 100%; }
.tlv__track--axis { height: 28px; background-image: none; }
.tlv__tick { position: absolute; top: 6px; color: var(--ink-muted); font-family: var(--font-mono); font-size: 11px; line-height: 16px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.tlv__ev { position: absolute; display: flex; align-items: center; gap: 6px; max-width: 100%; overflow: hidden; touch-action: none; -webkit-user-select: none; user-select: none; cursor: grab; }
.tlv__ev--ghosted { opacity: 0.4; }
.tlv__handle { position: absolute; top: 0; bottom: 0; z-index: 1; display: flex; align-items: center; justify-content: center; width: 8px; cursor: ew-resize; opacity: 0; }
.tlv__handle--start { left: 0; }
.tlv__handle--end { right: 0; }
.tlv__handle::after { content: ''; width: 4px; height: 16px; border-radius: 2px; background: var(--accent); }
.tlv__ghost-title { min-width: 0; padding: 0 6px; overflow: hidden; color: var(--ink); font-size: 12px; line-height: 16px; text-overflow: ellipsis; white-space: nowrap; }
.tlv__ev:hover .tlv__handle, .tlv__ev:focus-visible .tlv__handle, .tlv__ev[aria-pressed="true"] .tlv__handle, .tlv__handle:hover { opacity: 1; }
.tlv--dragging, .tlv--dragging * { -webkit-user-select: none; user-select: none; cursor: grabbing; }
.tlv--dragging .tlv__handle, .tlv--dragging .tlv__handle * { cursor: ew-resize; }
:global(body.tlv-resizing *) { cursor: ew-resize !important; }
.tlv__track--target { background-color: var(--accent-tint); }
.tlv__ghost--move { z-index: 2; }
.tlv__ghost--invalid { border-color: var(--danger); background: transparent; }
.tlv__draft { position: absolute; top: 4px; height: 28px; box-sizing: border-box; border: 1.5px dashed var(--entity-event); border-radius: var(--radius-md); opacity: 0.7; pointer-events: none; }
.tlv__draft--point { width: 28px; }
.tlv__draft--range { overflow: hidden; }
.tlv__draft-title { display: block; color: var(--ink); font-size: 12px; line-height: 16px; white-space: nowrap; }
.tlv__draft--range .tlv__draft-title { padding: 0 6px; overflow: hidden; text-overflow: ellipsis; }
.tlv__draft--point .tlv__draft-title { position: absolute; top: 32px; left: 50%; transform: translateX(-50%); }
.tlv__draft-edge { position: absolute; top: 0; bottom: 0; z-index: 3; display: flex; align-items: center; justify-content: center; width: 16px; color: var(--accent-text); background: var(--accent-tint); pointer-events: none; }
.tlv__draft-edge--left { left: 0; }
.tlv__draft-edge--right { right: 0; }
.tlv__drag-tip { position: fixed; z-index: 10; padding: 2px 8px; border-radius: var(--radius-md); background: var(--ink); color: var(--surface-0); font-family: var(--font-mono); font-size: 11px; line-height: 16px; white-space: nowrap; pointer-events: none; }
.tlv__sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.tlv__ev[aria-pressed="true"] { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.tlv__ghost { position: absolute; top: 2px; bottom: 2px; display: flex; align-items: center; justify-content: center; border: 1.5px dashed var(--accent-text); border-radius: var(--radius-md); background: var(--accent-tint); pointer-events: none; }
.tlv__hint { color: var(--accent-text); font-family: var(--font-mono); font-size: 11px; line-height: 16px; }
.tlv__mark { display: inline-block; width: 8px; height: 8px; background: var(--entity-event); }
.tlv__ev.tlv__ev--point { width: 28px; height: 28px; padding: 0; border: 0; background: transparent; box-shadow: none; overflow: visible; justify-content: center; }
.tlv__ev--point .tlv__mark { box-sizing: border-box; display: flex; align-items: center; justify-content: center; width: 28px; height: 28px; border: 1.5px solid var(--entity-event); border-radius: var(--radius-md); background: var(--surface-3); }
.tlv__ev--point .tlv__mark::after { content: ''; width: 8px; height: 8px; background: var(--entity-event); }
.tlv__ev--point .tlv__text { position: absolute; top: 32px; left: 50%; transform: translateX(-50%); max-width: none; color: var(--ink); font-size: 12px; line-height: 16px; white-space: nowrap; overflow: visible; }
.tlv__ev--point .tlv__origin { position: absolute; top: -4px; right: -6px; }
.tlv__text { overflow: hidden; text-overflow: ellipsis; }
.tlv__origin { color: var(--accent-text); }
.tlv__lane-add { display: flex; flex-direction: column; gap: var(--space-3); }
.tlv__lane-field { display: flex; flex-direction: column; gap: var(--space-2); padding-left: var(--space-3); color: var(--ink-muted); font-size: 12px; }
.tlv__lane-field .nl-input { width: 100%; }
.tlv__lane-field .nl-input[aria-invalid="true"] { border-color: var(--danger); }
.tlv__lane-actions { display: flex; justify-content: flex-end; gap: var(--space-2); }
.tlv__tray { margin-top: var(--space-4); padding: var(--space-3); border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--surface-2); box-shadow: var(--shadow-md); }
.tlv__tray-head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); }
.tlv__tray-title { margin: 0; font-size: 13px; font-weight: 600; color: var(--ink); }
.tlv__tray-hint { color: var(--ink-muted); font-size: 12px; }
.tlv__count { margin-left: 4px; color: var(--ink-muted); font-family: var(--font-mono); font-size: 11px; }
.tlv__tray-list { display: flex; flex-wrap: wrap; gap: 6px; margin: var(--space-2) 0 0; padding: 0; list-style: none; }
.tlv__tray-list .nl-tag { touch-action: none; }
.tlv__tray-list .nl-tag[aria-pressed="true"] { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.tlv__open { display: flex; align-items: center; justify-content: center; height: 32px; margin-top: var(--space-3); border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface-2); color: var(--ink); font-size: 14px; font-weight: 500; text-decoration: none; }
.tlv__caption { margin: var(--space-3) 0 0; color: var(--ink-muted); font-family: var(--font-mono); font-size: 11px; line-height: 16px; }
.nl-btn:focus-visible, .nl-tag:focus-visible, .tlv__ev:focus-visible, .tlv__scale-btn:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) {
  .tlv__ev, .tlv__handle, .nl-btn { transition: none; }
}
</style>
