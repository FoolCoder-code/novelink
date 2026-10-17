<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  createEvent,
  createLane,
  listEvents,
  listLanes,
  revertEventOverride,
  setEventOverride,
  updateEvent,
  type EffectiveEvent,
  type Lane,
} from '@/api/timeline'
import { getManuscriptTree } from '@/api/manuscript'
import { listEntries } from '@/api/world'
import ViewBar from '@/components/db/ViewBar.vue'
import TimelineEventForm, { type EventFormMode } from '@/components/timeline/TimelineEventForm.vue'
import { useUnsavedGuard } from '@/composables/useUnsavedGuard'
import { labelNow, useLabel } from '@/i18n/label'
import { formatDate } from '@/timeline/date'
import { draftFromEvent, draftIssue, emptyDraft, planSave, toInput, type EventDraft, type EventField } from '@/timeline/draft'
import { buildLayout, PX_PER_YEAR } from '@/timeline/layout'
import { useDirtyStore } from '@/stores/dirty'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'

type PanelMode = 'idle' | 'create' | 'view' | 'edit'

const ROW_PX = 36
/** Date fields are overridden together, so the start always carries its end and precision. */
const DATE_FIELDS: EventField[] = ['start', 'end', 'precision']

const label = useLabel()
const session = useSessionStore()
const toast = useToastStore()
const dirtyStore = useDirtyStore()

const isGroup = computed(() => session.kind === 'group')
const pageTitle = computed(() => (isGroup.value ? label('群組時間軸', 'Group timeline') : label('時間軸', 'Timeline')))

const events = ref<EffectiveEvent[]>([])
const lanes = ref<Lane[]>([])
const entries = ref<{ id: string; name: string }[]>([])
const scenes = ref<{ id: string; title: string }[]>([])
const loaded = ref(false)

const selectedId = ref<string | null>(null)
const mode = ref<PanelMode>('idle')
const draft = ref<EventDraft>(emptyDraft())
const snapshot = ref('')
const invalidField = ref<string | null>(null)
const newLaneName = ref('')
const sortKey = ref<'created' | 'title'>('created')

const sortOptions = computed(() => [
  { value: 'created', label: label('建立順序', 'Created') },
  { value: 'title', label: label('標題', 'Title') },
])

const selected = computed(() => events.value.find((e) => e.event.id === selectedId.value) ?? null)
const layout = computed(() => buildLayout(events.value, lanes.value))
const unscheduled = computed(() => {
  const list = events.value.filter((e) => e.event.start === null)
  if (sortKey.value === 'title') list.sort((a, b) => a.event.title.localeCompare(b.event.title))
  return list
})
const panelOpen = computed(() => mode.value !== 'idle')
const formMode = computed<EventFormMode>(() => (mode.value === 'idle' ? 'view' : mode.value))
const inherited = computed(() => mode.value !== 'create' && selected.value !== null && selected.value.source !== 'own')
const overridden = computed<EventField[]>(() => (selected.value?.overriddenFields ?? []) as EventField[])
const isDirty = computed(
  () => (mode.value === 'create' || mode.value === 'edit') && JSON.stringify(draft.value) !== snapshot.value,
)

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

/** Resolves false when the user keeps the draft. Discarding a draft also closes the panel. */
async function leavePanel(): Promise<boolean> {
  if (!isDirty.value) return true
  return dirtyStore.confirmDiscard()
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
    entries.value = (await listEntries(null)).map((e) => ({ id: e.id, name: e.name }))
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

function openCreate() {
  void (async () => {
    if (!(await leavePanel())) return
    selectedId.value = null
    mode.value = 'create'
    setDraft(emptyDraft())
  })()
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
      else for (const o of plan.overrides) await setEventOverride(plan.groupEventId, o.field, o.valueJson)
      await afterWrite(true)
    }
    return true
  } catch (e) {
    toast.pushError(e)
    await loadEvents()
    return false
  }
}

function fieldsOf(field: EventField): EventField[] {
  return field === 'start' ? DATE_FIELDS : [field]
}

async function overrideField(field: EventField) {
  const item = selected.value
  if (!item) return
  try {
    for (const f of fieldsOf(field)) await setEventOverride(item.event.id, f, JSON.stringify(item.event[f]))
    await afterWrite(false)
  } catch (e) {
    toast.pushError(e)
    await loadEvents()
  }
}

async function revertField(field: EventField) {
  const item = selected.value
  if (!item) return
  try {
    for (const f of fieldsOf(field)) await revertEventOverride(item.event.id, f)
    await afterWrite(true)
  } catch (e) {
    toast.pushError(e)
    await loadEvents()
  }
}

async function addLane() {
  const name = newLaneName.value.trim()
  if (!name) {
    toast.push(labelNow('軌道名稱不可為空', 'Lane name is required'), 'error')
    return
  }
  try {
    await createLane(name)
    newLaneName.value = ''
    lanes.value = await listLanes()
  } catch (e) {
    toast.pushError(e)
  }
}

onMounted(async () => {
  await Promise.all([loadEvents(), loadPeople()])
})
</script>

<template>
  <section class="tlv" :aria-label="pageTitle">
    <header class="tlv__bar">
      <h1 class="tlv__title">{{ pageTitle }}</h1>
      <span class="tlv__spacer" />
      <button
        type="button"
        class="nl-btn nl-btn--sm"
        :class="panelOpen ? 'nl-btn--secondary' : 'nl-btn--primary'"
        @click="openCreate"
      >{{ label('新增事件', 'New event') }}</button>
    </header>

    <div class="tlv__body" :class="{ 'tlv__body--panel': panelOpen }">
      <div class="tlv__main">
        <p v-if="loaded && events.length === 0" class="tlv__empty">
          {{ label('尚無事件。按「新增事件」建立第一個事件。', 'No events yet. Use "New event" to add the first one.') }}
        </p>

        <div v-else-if="events.length" class="tlv__scroll">
          <div class="tlv__row tlv__row--axis">
            <div class="tlv__name" />
            <div class="tlv__track tlv__track--axis" :style="{ width: `${layout.width}px` }">
              <span
                v-for="t in layout.ticks"
                :key="t"
                class="tlv__tick"
                :style="{ left: `${(t - layout.from) * PX_PER_YEAR}px` }"
              >Y{{ t }}</span>
            </div>
          </div>

          <div v-for="lane in layout.lanes" :key="lane.laneId ?? 'none'" class="tlv__row">
            <div class="tlv__name">{{ laneName(lane.laneId) }}</div>
            <div class="tlv__track" :style="{ width: `${layout.width}px`, height: `${lane.rows * ROW_PX + 8}px` }">
              <button
                v-for="item in lane.items"
                :key="item.event.event.id"
                type="button"
                class="nl-ev tlv__ev"
                :class="{ 'nl-ev--range': item.event.event.end }"
                :style="{
                  left: `${item.x}px`,
                  top: `${item.row * ROW_PX + 4}px`,
                  width: item.event.event.end ? `${item.width}px` : undefined,
                }"
                :aria-pressed="item.event.event.id === selectedId"
                :title="item.event.event.title"
                @click="openEvent(item.event)"
              >
                <span v-if="!item.event.event.end" class="tlv__mark" aria-hidden="true" />
                <span class="tlv__text">{{ item.event.event.title }}</span>
                <span v-if="item.event.source !== 'own'" class="tlv__origin" aria-hidden="true">↓</span>
                <span v-if="item.event.source === 'overridden'" class="tlv__origin" aria-hidden="true">●</span>
                <span class="tlv__sr">
                  {{ item.event.event.start ? formatDate(item.event.event.start) : '' }}
                </span>
              </button>
            </div>
          </div>

        </div>

        <form v-if="loaded" class="tlv__lane-add" @submit.prevent="addLane">
          <input
            v-model="newLaneName"
            class="nl-input"
            type="text"
            :aria-label="label('新軌道名稱', 'New lane name')"
            :placeholder="label('新軌道名稱', 'New lane name')"
          />
          <button type="submit" class="nl-btn nl-btn--sm nl-btn--secondary">{{ label('新增軌道', 'Add lane') }}</button>
        </form>

        <section v-if="unscheduled.length" class="tlv__tray" :aria-label="label('未排程事件', 'Unscheduled events')">
          <div class="tlv__tray-head">
            <h2 class="tlv__tray-title">
              {{ label('未排程事件', 'Unscheduled') }}
              <span class="tlv__count">{{ unscheduled.length }}</span>
            </h2>
            <ViewBar :sort-options="sortOptions" :sort="sortKey" @update:sort="sortKey = $event as 'created' | 'title'" />
          </div>
          <ul class="tlv__tray-list">
            <li v-for="item in unscheduled" :key="item.event.id">
              <button
                type="button"
                class="nl-tag"
                :aria-pressed="item.event.id === selectedId"
                @click="openEvent(item)"
              >{{ item.event.title }}</button>
            </li>
          </ul>
        </section>
      </div>

      <aside v-if="panelOpen" class="tlv__panel" :aria-label="label('事件面板', 'Event panel')">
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
          @submit="submit"
          @cancel="cancel"
          @edit="startEdit"
          @override="overrideField"
          @revert="revertField"
        />
      </aside>
    </div>
  </section>
</template>

<style scoped>
.tlv { display: grid; grid-template-rows: auto minmax(0, 1fr); height: 100%; min-height: 0; }
.tlv__bar { display: flex; align-items: center; gap: var(--space-3); padding: var(--space-3) var(--space-4); border-bottom: 1px solid var(--border); }
.tlv__title { margin: 0; font-size: 16px; font-weight: 600; color: var(--ink); }
.tlv__spacer { flex: 1; }
.tlv__body { display: grid; grid-template-columns: minmax(0, 1fr); min-height: 0; }
.tlv__body--panel { grid-template-columns: minmax(0, 1fr) 320px; }
.tlv__main { min-width: 0; min-height: 0; overflow: auto; padding: var(--space-3) var(--space-4); }
.tlv__panel { min-width: 0; padding: var(--space-4); overflow: auto; border-left: 1px solid var(--border); background: var(--surface-2); }
.tlv__empty { margin: var(--space-4) 0; color: var(--ink-muted); font-size: 13px; }
.tlv__scroll { overflow-x: auto; }
.tlv__row { display: grid; grid-template-columns: 120px auto; align-items: stretch; border-bottom: 1px solid var(--border); }
.tlv__row--axis { border-bottom-color: var(--border-strong); }
.tlv__name { padding: 8px 8px 0 0; color: var(--ink-muted); font-size: 12px; line-height: 16px; }
.tlv__track { position: relative; background-image: linear-gradient(to right, var(--border) 1px, transparent 1px); background-size: 120px 100%; }
.tlv__track--axis { height: 28px; background-image: none; }
.tlv__tick { position: absolute; top: 6px; color: var(--ink-muted); font-family: var(--font-mono); font-size: 11px; line-height: 16px; font-variant-numeric: tabular-nums; }
.tlv__ev { position: absolute; max-width: 100%; overflow: hidden; }
.tlv__ev[aria-pressed="true"] { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.tlv__mark { display: inline-block; width: 8px; height: 8px; background: var(--entity-event); }
.tlv__text { overflow: hidden; text-overflow: ellipsis; }
.tlv__origin { color: var(--ink-muted); }
.tlv__sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.tlv__lane-add { display: flex; gap: var(--space-2); margin-top: var(--space-3); max-width: 360px; }
.tlv__lane-add .nl-input { flex: 1; min-width: 0; }
.tlv__tray { margin-top: var(--space-4); padding: var(--space-3); border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--surface-2); }
.tlv__tray-head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); }
.tlv__tray-title { margin: 0; font-size: 13px; font-weight: 600; color: var(--ink); }
.tlv__count { margin-left: 4px; color: var(--ink-muted); font-family: var(--font-mono); font-size: 11px; }
.tlv__tray-list { display: flex; flex-wrap: wrap; gap: 6px; margin: var(--space-2) 0 0; padding: 0; list-style: none; }
.tlv__tray-list .nl-tag[aria-pressed="true"] { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.nl-btn:focus-visible, .nl-tag:focus-visible, .tlv__ev:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) {
  .tlv__ev, .nl-btn { transition: none; }
}
</style>
