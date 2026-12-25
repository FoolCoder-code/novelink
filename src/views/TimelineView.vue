<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ZoomIn, ZoomOut } from 'lucide-vue-next'
import {
  applyEventOverrides,
  createEvent,
  deleteEvent,
  listEvents,
  listLanes,
  updateEvent,
  type EffectiveEvent,
  type EventDate,
  type EventWrite,
  type Lane,
} from '@/api/timeline'
import { listEntries, listSlots, listTypes } from '@/api/world'
import ViewBar, { type ViewBarOption } from '@/components/db/ViewBar.vue'
import CalendarSelect from '@/components/timeline/CalendarSelect.vue'
import LaneAppearancePicker from '@/components/timeline/LaneAppearancePicker.vue'
import LaneMenu, { type LaneOption } from '@/components/timeline/LaneMenu.vue'
import TimelineBlock from '@/components/timeline/TimelineBlock.vue'
import TimelineLegend from '@/components/timeline/TimelineLegend.vue'
import TimelineEventForm, { type EventFormMode } from '@/components/timeline/TimelineEventForm.vue'
import TimelineEventSidebar from '@/components/timeline/TimelineEventSidebar.vue'
import TimelineEventList from '@/components/timeline/TimelineEventList.vue'
import TimelineEventLinks from '@/components/timeline/TimelineEventLinks.vue'
import { useEntryNavigation } from '@/composables/useEntryNavigation'
import { useInspectorPanel } from '@/composables/useInspectorPanel'
import { useUnsavedGuard } from '@/composables/useUnsavedGuard'
import { labelNow, useLabel } from '@/i18n/label'
import {
  draftFromEvent,
  draftIssue,
  emptyDraft,
  calendarIssue,
  eventRulesetId,
  planSave,
  toInput,
  type EventDraft,
  type EventField,
} from '@/timeline/draft'
import { laneNeighbors, type LaneNeighbors } from '@/timeline/neighbors'
import { legendOrigins } from '@/timeline/origin'
import { sortEvents, type SortKey } from '@/timeline/list'
import { precisionOf, SCALES, unitName, ZOOM_LEVELS, type Scale } from '@/timeline/scale'
import { GREGORIAN } from '@/timeline/rulesetMath'
import { useRulesetName } from '@/timeline/rulesetName'
import { useCalendarBlocks } from '@/timeline/useCalendarBlocks'
import { useCalendarStore } from '@/stores/calendar'
import { useConfirmStore } from '@/stores/confirm'
import { useDirtyStore } from '@/stores/dirty'
import { useEventLinksStore } from '@/stores/eventLinks'
import { useSessionStore } from '@/stores/session'
import { useTimelineSyncStore } from '@/stores/timelineSync'
import { useToastStore } from '@/stores/toast'
import { deleteNote, usePageReload } from '@/stores/undo'
import { NO_LANE, laneKeyOf } from '@/timeline/eventList'
import { useKeyboardMove } from '@/timeline/useKeyboardMove'
import { useLaneEditor } from '@/timeline/useLaneEditor'
import { useSpanSave, writeOverrides } from '@/timeline/useSpanSave'

type PanelMode = 'idle' | 'create' | 'edit'
type ViewMode = 'timeline' | 'list' | 'table'
type BlockInstance = InstanceType<typeof TimelineBlock>

const NO_NEIGHBORS: LaneNeighbors = { previous: null, next: null }

/** Date fields are overridden together, so the start always carries its end and precision. */
const DATE_FIELDS: EventField[] = ['start', 'end', 'precision']

const label = useLabel()
const nameOf = useRulesetName()
const session = useSessionStore()
const toast = useToastStore()
const dirtyStore = useDirtyStore()
const confirm = useConfirmStore()
const calendars = useCalendarStore()
const links = useEventLinksStore()
const syncPrefs = useTimelineSyncStore()
const router = useRouter()
const { entryPath } = useEntryNavigation()

const isGroup = computed(() => session.kind === 'group')
/** A project with a group attached: its own events are project-owned and inherited events can appear. */
const projectScope = computed(() => !isGroup.value && session.info?.groupStatus === 'attached')
const legend = computed(() => legendOrigins(projectScope.value))
const pageTitle = computed(() => (isGroup.value ? label('群組時間軸', 'Group timeline') : label('時間軸', 'Timeline')))

const events = ref<EffectiveEvent[]>([])
const lanes = ref<Lane[]>([])
const entries = ref<{ id: string; name: string; typeId: string }[]>([])
/** The current name of the event type's place field, a system field the author may rename. */
const placeField = ref<string | null>(null)

const selectedId = ref<string | null>(null)
const mode = ref<PanelMode>('idle')
const draft = ref<EventDraft>(emptyDraft())
const snapshot = ref('')
const invalidField = ref<string | null>(null)
const mainEl = ref<HTMLElement | null>(null)
/** The mounted blocks by calendar id, which the page reveals events and reads drags through. */
const blockRefs: Partial<Record<string, BlockInstance>> = {}
const scale = ref<Scale>('year')
const zoomIndex = ref(ZOOM_LEVELS.indexOf(1))
const zoom = computed(() => ZOOM_LEVELS[zoomIndex.value])
const view = ref<ViewMode>('timeline')
const sort = ref<SortKey>('date')
const hiddenLanes = ref<string[]>([])
const scopeId = computed(() => session.info?.id ?? '')
const syncOn = computed(() => syncPrefs.enabledFor(scopeId.value))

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

/** An existing event's form lists only lanes of its calendar, so the lane picker cannot move it across calendars. */
const formLanes = computed(() => {
  if (mode.value === 'create' || !selected.value) return lanes.value
  const calendar = eventRulesetId(selected.value.event)
  return lanes.value.filter((lane) => lane.rulesetId === calendar)
})
const { blocks, lanesOf, eventsOf, viewStartOf, zoomOf, pan } = useCalendarBlocks({
  lanes,
  events,
  rulesets: computed(() => calendars.rulesets),
  scale,
  zoom,
  sync: syncOn,
})
const calendarNames = computed(() => Object.fromEntries(calendars.rulesets.map((ruleset) => [ruleset.id, nameOf(ruleset)])))
const selectedCalendar = computed(() => (selected.value ? eventRulesetId(selected.value.event) : null))
/** The same-lane events either side of the selection, on its own calendar. Both are null until an event is selected. */
const neighbors = computed(() => {
  const ruleset = blocks.value.find((block) => block.id === selectedCalendar.value)?.ruleset ?? GREGORIAN
  return laneNeighbors(events.value, selectedId.value ?? '', lanes.value, (key) => hiddenLanes.value.includes(key), ruleset)
})
const showTimeline = computed(() => view.value === 'timeline' && (events.value.length > 0 || lanes.value.length > 0))
/** The open draft and the event being edited, as the timeline block previews them. */
// An open event shows its draft on the axis only once the draft differs; until then its own chip stands.
const blockDraft = computed(() => (mode.value === 'create' || (mode.value === 'edit' && isDirty.value) ? draft.value : null))
const editingId = computed(() => (mode.value === 'edit' && isDirty.value ? selectedId.value : null))
const panelOpen = computed(() => mode.value !== 'idle')
/** The open side panel, which the month wheel docks to. */
const panel = ref<HTMLElement | null>(null)
const formMode = computed<EventFormMode>(() => (mode.value === 'idle' ? 'view' : mode.value))
const inherited = computed(() => mode.value !== 'create' && selected.value !== null && selected.value.source !== 'own')
/** The event's location is the only database entry it references, so it is what 「在設定庫開啟」 opens. */
/** The selected event's entry, which shares its id. Null while creating, or before the entries load. */
const selectedEntryPath = computed(() => {
  const entry = entries.value.find((e) => e.id === selected.value?.event.id)
  return entry ? entryPath(entry.typeId, entry.id) : null
})
/** The event's place, opened in the database. Named, so it is not taken for the event's own entry. */
const place = computed(() => {
  const id = selected.value?.event.locationEntryId
  const entry = id ? entries.value.find((e) => e.id === id) : undefined
  return entry ? { name: entry.name, path: entryPath(entry.typeId, entry.id), field: placeField.value } : null
})
const canDelete = computed(() => mode.value === 'edit' && selected.value?.source === 'own')
const overridden = computed<EventField[]>(() => (selected.value?.overriddenFields ?? []) as EventField[])
const isDirty = computed(
  () => (mode.value === 'create' || mode.value === 'edit') && JSON.stringify(draft.value) !== snapshot.value,
)

const { writes, announcement, waitIfSaving, formBlocks, saveIssue, commitSpan } = useSpanSave({
  events,
  lanes,
  selectedId,
  dirty: isDirty,
  scale,
  reload: loadEvents,
  refreshSelected,
  onShift,
})
const { onScaleKey } = useKeyboardMove({ lanes, hiddenLanes, mainEl, scale, commitSpan })
const {
  laneFormOpen,
  laneFormDirty,
  laneNameInvalid,
  newLaneName,
  newLaneShape,
  newLaneColor,
  newLaneRulesetId,
  editingLaneId,
  renameInvalidId,
  openLaneForm,
  openLaneEdit,
  cancelLaneForm,
  closeLaneForm,
  saveLane,
  toggleLane,
  renameLaneTo,
  removeLane,
  moveLane,
} = useLaneEditor({ lanes, hiddenLanes, leavePanel, reload: loadEvents })
useInspectorPanel(
  computed(() => panelOpen.value || laneFormOpen.value),
  dismissPanel,
)

const laneOptions = computed<LaneOption[]>(() => [
  ...lanes.value.map((lane) => ({ key: lane.id, name: lane.name, origin: lane.origin, shape: lane.shape, color: lane.color })),
  { key: NO_LANE, name: label('未分軌', 'No lane'), origin: 'none', shape: 'circle', color: null },
])
const listItems = computed(() =>
  sortEvents(
    events.value.filter((e) => !hiddenLanes.value.includes(laneKeyOf(e.event.laneId, lanes.value))),
    sort.value,
  ),
)
/** A block's footer: its own counts, and the selection when the selected event is on this block. */
function captionOf(items: EffectiveEvent[]): string {
  const unscheduled = items.filter((e) => e.event.start === null).length
  const parts = [label(`${items.length} 事件 · ${unscheduled} 未排程`, `${items.length} events · ${unscheduled} unscheduled`)]
  if (selected.value && items.some((e) => e.event.id === selectedId.value)) {
    parts.push(
      label(
        `已選 ${selected.value.event.title} · ${unitName(scale.value)[0]}刻度`,
        `Selected ${selected.value.event.title} · ${unitName(scale.value)[1]} scale`,
      ),
    )
  }
  return parts.join(' · ')
}

const guard = useUnsavedGuard('timeline', {
  save: async () => {
    if (!(await submit())) throw new Error('timeline draft is invalid')
  },
  discard: () => closePanel(),
})
watch(isDirty, (dirty) => (dirty ? guard.markDirty() : guard.markClean()))

function changeZoom(step: -1 | 1) {
  zoomIndex.value = Math.min(ZOOM_LEVELS.length - 1, Math.max(0, zoomIndex.value + step))
}

function scaleLabel(next: Scale): string {
  return label(...unitName(next))
}

function setDraft(next: EventDraft) {
  draft.value = next
  snapshot.value = JSON.stringify(next)
  invalidField.value = null
}

/** A chosen event opens ready to edit; Save and Cancel show once its draft changes. */
function showEvent(item: EffectiveEvent) {
  selectedId.value = item.event.id
  mode.value = 'edit'
  setDraft(draftFromEvent(item.event))
}

function closePanel() {
  selectedId.value = null
  mode.value = 'idle'
  invalidField.value = null
}

/** Resolves false when the user keeps a draft, whether the event form's or the lane name. Otherwise both close. */
async function leavePanel(): Promise<boolean> {
  const dirty = isDirty.value || laneFormDirty.value
  if (dirty && !(await dirtyStore.confirmDiscard())) return false
  closeLaneForm()
  return true
}

async function loadEvents(): Promise<void> {
  try {
    const [all, laneList] = await Promise.all([listEvents(null), listLanes()])
    events.value = all
    lanes.value = laneList
    await links.load()
  } catch (e) {
    toast.pushError(e, labelNow('時間軸載入失敗。', 'Could not load the timeline.'))
  }
}

/** Reads the place field's name. Without it the panel names the row by the built-in name. */
async function loadPlaceField(): Promise<void> {
  try {
    const type = (await listTypes()).find((t) => t.entryType.systemKey === 'event')
    const slot = type && (await listSlots(type.entryType.id)).find((s) => s.systemKey === 'place')
    placeField.value = slot?.name ?? null
  } catch {
    placeField.value = null
  }
}

async function loadPeople(): Promise<void> {
  try {
    entries.value = (await listEntries(null)).map((e) => ({ id: e.id, name: e.name, typeId: e.typeId }))
  } catch (e) {
    toast.pushError(e, labelNow('無法載入條目。', 'Could not load entries.'))
  }
}

function openEntry() {
  if (selectedEntryPath.value) void router.push(selectedEntryPath.value)
}

/** After a write, reload and keep the selected event. Its draft follows the stored value unless it has changes of its own. */
async function afterWrite(reseed: boolean) {
  const id = selectedId.value
  await loadEvents()
  const item = id ? events.value.find((e) => e.event.id === id) : undefined
  if (!item) {
    closePanel()
    return
  }
  if (reseed || (mode.value === 'edit' && !isDirty.value)) showEvent(item)
}

/** The create form's preview follows the author's dates only when the form was opened from the + menu. */
let draftCentred = false

function startCreate(next: EventDraft, centre = false) {
  void (async () => {
    if (!(await leavePanel())) return
    selectedId.value = null
    mode.value = 'create'
    draftCentred = centre
    setDraft(next)
  })()
}

function openCreate() {
  startCreate(emptyDraft(), true)
}

function selectFromList(item: EffectiveEvent) {
  openEvent(item)
  blockRefs[eventRulesetId(item.event)]?.reveal(item)
}

/** A linked event picked in the Links tab: selected and brought into view, as from the list. */
function openLinked(entryId: string) {
  const item = events.value.find((e) => e.event.id === entryId)
  if (item) selectFromList(item)
}

function setBlockRef(id: string, el: BlockInstance | null) {
  if (el) blockRefs[id] = el
  else delete blockRefs[id]
}

function setSync(value: boolean) {
  void syncPrefs.set(scopeId.value, value)
}

function openEvent(item: EffectiveEvent) {
  void (async () => {
    if (item.event.id === selectedId.value && mode.value !== 'idle') return
    if (!(await leavePanel())) return
    showEvent(item)
  })()
}

/** The panel close asks first, as leaving does, so a refused discard keeps the draft and the panel. */
async function dismissPanel() {
  if (await leavePanel()) closePanel()
}

/** Cancel drops the changes and keeps the event open; with none to drop, it closes the panel. */
async function cancel() {
  const revert = mode.value === 'edit' && selected.value && isDirty.value
  if (!(await leavePanel())) return
  if (revert && selected.value) showEvent(selected.value)
  else closePanel()
}

/** Blocked marks stay until the selection moves, except onto the first blocked event that a shift selects. */
watch(selectedId, (id) => {
  if (id !== links.blocked[0]) links.clearBlocked()
})

/** Reports a write's moved and blocked events. The first blocked event becomes the selection. */
function noteShifts(write: EventWrite) {
  const [first] = links.reportShift(write)
  if (first) selectedId.value = first
}

/** After a drag or keyboard write, opens the first blocked event and focuses it. */
function onShift(write: EventWrite) {
  const [first] = links.reportShift(write)
  const item = first ? events.value.find((e) => e.event.id === first) : undefined
  if (!item) return
  openEvent(item)
  void nextTick(() => mainEl.value?.querySelector<HTMLElement>(`[data-event-id="${first}"]`)?.focus())
}

/** Reports a lane of another calendar and returns true when the event cannot move there. */
function refuseCalendar(laneId: string | null, rulesetId: string): boolean {
  const issue = calendarIssue(lanes.value, laneId, rulesetId)
  if (issue) toast.push(labelNow(issue.zh, issue.en), 'error')
  return issue !== null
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
  const current = mode.value === 'edit' ? selected.value : null
  const calendar = draft.value.rulesetId
  if (refuseCalendar(draft.value.laneId, calendar)) return false
  const input = toInput(draft.value, calendar)
  try {
    if (mode.value === 'create') {
      const created = await createEvent(input)
      await Promise.all([loadEvents(), loadPeople()])
      const item = events.value.find((e) => e.event.id === created.id)
      if (item) showEvent(item)
      else closePanel()
      return true
    }
    if (mode.value === 'edit' && current) {
      const plan = planSave(current, input)
      if (plan.kind === 'update') noteShifts(await updateEvent(plan.id, input))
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
    text: labelNow(`刪除「${item.event.title}」？${deleteNote().zh}`, `Delete "${item.event.title}"? ${deleteNote().en}`),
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

/** Opens the form with a start (and optional end) from the axis. Range and point creation both come through here. */
function createAt(start: EventDate, end: EventDate | null, laneId: string | null, unit: Scale, rulesetId: string) {
  const next = emptyDraft(laneId, rulesetId)
  next.start = { ...start }
  next.end = end ? { ...end } : emptyDraft().start
  next.precision = precisionOf(unit)
  startCreate(next)
}

/** Own events are updated in place. Inherited events are scheduled by overriding the same fields the form would. */
async function schedule(item: EffectiveEvent, start: EventDate, laneId: string | null) {
  if (waitIfSaving(item.event.id)) return
  await writes.run(item.event.id, () => writeSchedule(item, start, laneId))
}

async function writeSchedule(item: EffectiveEvent, start: EventDate, laneId: string | null) {
  if (refuseCalendar(laneId, eventRulesetId(item.event))) return
  let write: EventWrite | undefined
  try {
    if (item.source === 'own') {
      const next = draftFromEvent(item.event)
      next.start = { ...start }
      next.end = emptyDraft().start
      next.precision = precisionOf(scale.value)
      next.laneId = laneId
      write = await updateEvent(item.event.id, toInput(next, eventRulesetId(item.event)))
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
  if (write) onShift(write)
}

/** Keeps the open panel on the event after a write, so it shows the stored dates. */
function refreshSelected(id: string) {
  if (selectedId.value !== id) return
  const item = events.value.find((e) => e.event.id === id)
  if (item) showEvent(item)
  else closePanel()
}

/** The lane form and the event form pick from these, so they load once the page opens. */
async function loadCalendars(): Promise<void> {
  if (calendars.rulesets.length > 0) return
  try {
    await calendars.load()
  } catch (e) {
    toast.pushError(e)
  }
}

onMounted(async () => {
  await Promise.all([loadEvents(), loadPeople(), loadPlaceField(), loadCalendars(), syncPrefs.load(scopeId.value)])
})
usePageReload(() => Promise.all([afterWrite(true), loadPeople(), loadPlaceField()]))
onBeforeUnmount(() => {
  document.body.classList.remove('tlv-resizing')
})
</script>

<template>
  <section class="tlv" :class="{ 'tlv--dragging': Object.values(blockRefs).some((b) => b?.dragging) }" :aria-label="pageTitle">
    <p class="tlv__sr" aria-live="polite">{{ announcement }}</p>
    <div class="tlv__head">
    <header class="tlv__bar">
        <h1 class="tlv__title">{{ pageTitle }}</h1>
        <span class="tlv__spacer" />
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
        <label class="tlv__sync">
          <input type="checkbox" :checked="syncOn" @change="setSync(($event.target as HTMLInputElement).checked)" />
          {{ label('同步', 'Sync') }}
        </label>
        <ViewBar
          :sort-options="sortOptions"
          :sort="sort"
          :view-options="viewOptions"
          :view="view"
          @update:sort="sort = $event as SortKey"
          @update:view="view = $event as ViewMode"
        />
        <LaneMenu
          :lanes="laneOptions"
          :hidden="hiddenLanes"
          @toggle="toggleLane"
          :invalid-key="renameInvalidId"
          @rename="renameLaneTo"
          @edit="openLaneEdit"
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
        <TimelineEventList
          v-if="!showTimeline && events.length"
          :items="listItems"
          :mode="view === 'table' ? 'table' : 'list'"
          :lanes="lanes"
          :selected-id="selectedId"
          :project-scope="projectScope"
          @select="openEvent"
        />

        <TimelineBlock
          v-for="b in blocks"
          :key="b.id"
          :ref="(el) => setBlockRef(b.id, el as BlockInstance | null)"
          :events="eventsOf(b.id)"
          :lanes="lanesOf(b.id)"
          :all-lanes="lanes"
          :ruleset="b.ruleset"
          :calendar-name="blocks.length > 1 ? nameOf(b.ruleset) : null"
          :hidden-lanes="hiddenLanes"
          :timeline="showTimeline"
          :selected-id="selectedId"
          :has-selection="selected !== null"
          :neighbors="b.id === selectedCalendar ? neighbors : NO_NEIGHBORS"
          :scale="scale"
          :zoom="zoomOf(b)"
          :view-start="viewStartOf(b.id)"
          :sort="sort"
          :project-scope="projectScope"
          :draft="blockDraft"
          :editing-id="editingId"
          :centre-draft="draftCentred && mode === 'create'"
          :scroller="mainEl"
          :caption="captionOf(eventsOf(b.id))"
          :span-save="{ waitIfSaving, formBlocks, saveIssue, commitSpan }"
          @update:scale="scale = $event"
          @update:viewStart="pan(b.id, $event)"
          @select="openEvent"
          @create="(start, end, laneId, unit) => createAt(start, end, laneId, unit, b.id)"
          @schedule="schedule"
        />
      </div>

    </div>
  </section>

  <Teleport defer to="#shell-sidebar">
    <TimelineEventSidebar
      :events="events"
      :lanes="lanes"
      :calendar-names="calendarNames"
      :project-scope="projectScope"
      :selected-id="selectedId"
      @select="selectFromList"
    />
  </Teleport>

  <Teleport defer to="#shell-inspector">
    <section v-if="panelOpen || laneFormOpen" ref="panel" class="tlv__inspector" :aria-label="label('時間軸面板', 'Timeline panel')">
      <form
        v-if="laneFormOpen"
        class="tlv__lane-add"
        :aria-label="editingLaneId ? label('編輯軌道', 'Edit lane') : label('新增軌道', 'Add lane')"
        @submit.prevent="saveLane"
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
        <label class="tlv__lane-field">
          <span>{{ label('曆法', 'Calendar') }}</span>
          <CalendarSelect v-model="newLaneRulesetId" :disabled="editingLaneId !== null" />
        </label>
        <LaneAppearancePicker v-model:shape="newLaneShape" v-model:color="newLaneColor" />
        <div class="tlv__lane-actions">
          <button type="button" class="nl-btn nl-btn--sm nl-btn--secondary" @click="cancelLaneForm">{{ label('取消', 'Cancel') }}</button>
          <button type="submit" class="nl-btn nl-btn--sm nl-btn--primary">{{ label('儲存', 'Save') }}</button>
        </div>
      </form>
      <template v-else>
        <TimelineEventForm
          :draft="draft"
          :mode="formMode"
          :lanes="formLanes"
          :entry-path="selectedEntryPath"
          :inherited="inherited"
          :overridden="overridden"
          :invalid-field="invalidField"
          :deletable="canDelete"
          :dock-to="panel"
          :dirty="isDirty"
          :place="place"
          @submit="submit"
          @cancel="cancel"
          @delete="removeSelected"
          @entry="openEntry"
          @override="overrideField"
          @revert="revertField"
        >
          <template #links>
            <TimelineEventLinks v-if="selected && mode !== 'create'" :event="selected" :events="events" :links="links.links" @open="openLinked" />
          </template>
        </TimelineEventForm>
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
.tlv__bar { display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: var(--space-2) var(--space-3); padding: var(--space-3) var(--space-4); }
.tlv__bar > .nl-btn { flex: none; }
/* Every control in the bar is one height; the pills hold their inner buttons inside it. */
.tlv__bar .tlv__scale, .tlv__bar .tlv__zoom, .tlv__bar .tlv__sync, .tlv__bar > .nl-btn,
.tlv__bar :deep(.nl-seg), .tlv__bar :deep(.nl-vb__menu), .tlv__bar :deep(.nl-btn) { box-sizing: border-box; height: 32px; }
.tlv__bar .tlv__zoom .nl-btn { height: 26px; }
.tlv__bar .tlv__scale .tlv__scale-btn { height: 26px; }
.tlv__legend { padding: 0 var(--space-4) var(--space-2); }
.tlv__title { flex: none; margin: 0; font-size: 16px; font-weight: 600; color: var(--ink); white-space: nowrap; }
.tlv__spacer { flex: 1 1 0; min-width: 0; }
.tlv__scale, .tlv__zoom { flex: none; }
.tlv__panel-hint { margin: 0; padding: var(--space-4); color: var(--ink-muted); font-size: 13px; }
.tlv__zoom { display: inline-flex; align-items: center; gap: 2px; padding: 2px; border: 1px solid var(--border); border-radius: var(--radius-full); background: var(--surface-0); }
.tlv__sync { display: inline-flex; flex: none; align-items: center; gap: 6px; height: 32px; padding: 0 12px; border: 1px solid var(--border); border-radius: var(--radius-full); background: var(--surface-0); color: var(--ink); font-size: 13px; }
.tlv__sync input:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.tlv__zoom-value { min-width: 40px; color: var(--ink-muted); font-family: var(--font-mono); font-size: 11px; text-align: center; font-variant-numeric: tabular-nums; }
.tlv__scale { display: inline-flex; gap: 2px; padding: 2px; border: 1px solid var(--border); border-radius: var(--radius-full); background: var(--surface-0); }
.tlv__scale-btn { height: 28px; padding: 0 10px; border: 0; border-radius: var(--radius-full); background: transparent; color: var(--ink-muted); font: inherit; font-size: 13px; font-weight: 500; }
.tlv__scale-btn[aria-checked="true"] { background: var(--surface-2); color: var(--ink); box-shadow: var(--shadow-sm); }
.tlv__body { display: grid; grid-template-columns: minmax(0, 1fr); min-height: 0; }
.tlv__main { min-width: 0; min-height: 0; overflow: auto; padding: var(--space-3) var(--space-4); }
.tlv__inspector { display: flex; flex: 1 1 auto; flex-direction: column; min-width: 0; min-height: 0; padding: var(--space-4); overflow: auto; overflow-x: hidden; }
.tlv__inspector > * { max-width: 100%; min-width: 0; box-sizing: border-box; }
.tlv--dragging, .tlv--dragging * { -webkit-user-select: none; user-select: none; cursor: grabbing; }
.tlv__sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.tlv__lane-add { display: flex; flex-direction: column; gap: var(--space-3); }
.tlv__lane-field { display: flex; flex-direction: column; gap: var(--space-2); padding-left: var(--space-3); color: var(--ink-muted); font-size: 12px; }
.tlv__lane-field .nl-input { width: 100%; }
.tlv__lane-field .nl-input[aria-invalid="true"] { border-color: var(--danger); }
.tlv__lane-actions { display: flex; justify-content: flex-end; gap: var(--space-2); }
.nl-btn:focus-visible, .tlv__scale-btn:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) {
  .nl-btn { transition: none; }
}
</style>
