<script setup lang="ts">
import { computed, onMounted, ref, useId, watch } from 'vue'
import type { Lane } from '@/api/timeline'
import VisualDateRange from '@/components/datepicker/VisualDateRange.vue'
import SideTabs from '@/components/SideTabs.vue'
import CalendarSelect from '@/components/timeline/CalendarSelect.vue'
import LaneMark from '@/components/timeline/LaneMark.vue'
import OriginBadge from '@/components/OriginBadge.vue'
import { DEFAULT_RULESET_ID, type DateRangeValue } from '@/db/slots'
import { useLabel } from '@/i18n/label'
import { useCalendarStore } from '@/stores/calendar'
import { useToastStore } from '@/stores/toast'
import { endPrecision, formatDate, truncateTo } from '@/timeline/date'
import { dateDraft, laneRulesetId, toDate, toInput, type DateDraft, type EventDraft, type EventField } from '@/timeline/draft'
import { elapsedText } from '@/timeline/elapsed'

export type EventFormMode = 'create' | 'edit' | 'view'

const props = defineProps<{
  draft: EventDraft
  mode: EventFormMode
  lanes: Lane[]
  /** The event's entry page. Null when there is none to open, as while creating. */
  entryPath: string | null
  /** The event comes from a group. Only overridden fields are editable. */
  inherited: boolean
  overridden: EventField[]
  /** The field the last validation flagged. It gets `aria-invalid` and an error border. */
  invalidField: string | null
  /** Only events this project owns can be deleted. */
  deletable: boolean
  /** The side panel the month wheel docks to. Set in every mode. */
  dockTo?: HTMLElement | null
  /** The draft differs from the stored event, so Save and Cancel show. */
  dirty?: boolean
  /** The entry of the event's place, opened from the foot of the panel. */
}>()

const emit = defineEmits<{
  submit: []
  cancel: []
  delete: []
  entry: []
  override: [field: EventField]
  revert: [field: EventField]
}>()

const label = useLabel()
const uid = useId()
const calendar = useCalendarStore()
const toast = useToastStore()

const names: Record<EventField, [string, string]> = {
  title: ['標題', 'Title'],
  start: ['開始', 'Start'],
  end: ['結束', 'End'],
  precision: ['精度', 'Precision'],
  laneId: ['軌道', 'Lane'],
}

const isView = computed(() => props.mode === 'view')
const submitLabel = computed(() => (props.mode === 'create' ? label('建立', 'Create') : label('儲存', 'Save')))

function locked(field: EventField): boolean {
  return isView.value || (props.inherited && !props.overridden.includes(field))
}

function fieldName(field: EventField): string {
  return label(...names[field])
}

function setTitle(event: Event) {
  props.draft.title = (event.target as HTMLInputElement).value
}

function setLane(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  props.draft.laneId = value === '' ? null : value
}

/** Precision is internal and hidden. An edited date derives it again from its filled fields. */
const draftLane = computed(() => props.lanes.find((lane) => lane.id === props.draft.laneId) ?? null)

/** The lanes a draft on this calendar can use. Lanes of other calendars stay hidden. */
const calendarLanes = computed(() => props.lanes.filter((lane) => lane.rulesetId === props.draft.rulesetId))

/** The draft's calendar, which is the event's own. Falls back to Gregorian when it is not loaded. */
const ruleset = computed(() => {
  const id = props.draft.rulesetId
  return calendar.rulesets.find((r) => r.id === id) ?? calendar.rulesets.find((r) => r.id === DEFAULT_RULESET_ID)
})

/** Changing the calendar moves the lane to No lane when the lane uses another calendar. */
function setCalendar(rulesetId: string) {
  props.draft.rulesetId = rulesetId
  if (laneRulesetId(props.lanes, props.draft.laneId) !== rulesetId) props.draft.laneId = null
}

/**
 * The draft's dates as the pickers show them: cut to the event's precision, so a day event's filled hour does not
 * show, and a pick keeps it a day event instead of turning it into an hour one.
 */
const cut = (parts: DateDraft) => {
  const date = toDate(parts)
  return date && props.draft.precision ? truncateTo(date, endPrecision(date, props.draft.precision)) : date
}
const range = computed<DateRangeValue>(() => ({ start: cut(props.draft.start), end: cut(props.draft.end), precision: null }))

/** Writes the picked range into the draft in place, so the timeline's preview and ghost follow it. */
function setRange(value: DateRangeValue) {
  Object.assign(props.draft.start, dateDraft(value.start))
  Object.assign(props.draft.end, dateDraft(value.end))
  props.draft.precision = null
}

onMounted(() => {
  if (calendar.rulesets.length === 0) void loadRulesets()
})

async function loadRulesets() {
  try {
    await calendar.load()
  } catch (error) {
    toast.pushError(error)
  }
}

function invalid(field: EventField | 'start' | 'end'): boolean {
  return props.invalidField === field
}

/**
 * Summary: the event's time and its date editor. Links: what this event is linked to, then a search to add more; a
 * new event has none until it is created. The summary holds the time, so links, which can grow without end, get the
 * only other tab.
 */
type Tab = 'summary' | 'links'
const tab = ref<Tab>('summary')
const tabs = computed(() => [
  { id: 'summary' as const, label: label('摘要', 'Summary') },
  { id: 'links' as const, label: label('連結', 'Links'), disabledReason: props.mode === 'create' ? label('建立事件後才能連結', 'Create the event first to link it') : undefined },
])
watch(
  () => props.mode,
  (mode) => {
    if (mode === 'create') tab.value = 'summary'
  },
  { immediate: true },
)
// A flagged field is shown: the time is on the summary, the title and lane in the head above it.
watch(
  () => props.invalidField,
  (field) => {
    if (field === 'start' || field === 'end' || field === 'title' || field === 'laneId') tab.value = 'summary'
  },
)

const onSummary = computed(() => tab.value === 'summary')
const spanKind = computed(() => (!toDate(props.draft.start) ? 'none' : toDate(props.draft.end) ? 'range' : 'point'))
/** The note beside the date of a point or of an unscheduled event; a range shows how long it lasts instead. */
const spanText = computed(() => (spanKind.value === 'point' ? label('時間點', 'A point in time') : label('還沒有開始時間', 'No start yet')))

function shownDate(parts: DateDraft): string {
  const date = cut(parts)
  return date ? formatDate(date) : '—'
}

const elapsedShown = computed(() => {
  const start = toDate(props.draft.start)
  if (!start || !ruleset.value) return ''
  const end = toDate(props.draft.end)
  if (!end) return ''
  const text = elapsedText(start, end, ruleset.value, props.draft.precision ?? toInput(props.draft, props.draft.rulesetId).precision)
  return text ? label(`經過 ${text[0]}`, `${text[1]} between`) : ''
})
</script>

<template>
  <form class="tef" novalidate @submit.prevent="emit('submit')" @keydown.esc.prevent="emit('cancel')">
    <!-- The event's name heads the panel, with its lane under it. -->
    <header class="tef__id">
      <div class="tef__name-row">
        <input
          :id="`${uid}-title`"
          class="tef__name"
          type="text"
          autofocus
          :value="draft.title"
          :placeholder="label('事件名稱', 'Event name')"
          :aria-label="fieldName('title')"
          :disabled="locked('title')"
          :aria-invalid="invalid('title')"
          @input="setTitle($event)"
        />
        <OriginBadge v-if="inherited" origin="group" />
      </div>
      <div class="tef__lane tef__lane--quiet">
        <LaneMark v-if="draftLane" :lane="draftLane" />
        <select
          :id="`${uid}-lane`"
          class="nl-input"
          :value="draft.laneId ?? ''"
          :aria-label="fieldName('laneId')"
          :disabled="locked('laneId')"
          @change="setLane($event)"
        >
          <option value="">{{ label('未分軌', 'No lane') }}</option>
          <option v-for="lane in calendarLanes" :key="lane.id" :value="lane.id">{{ lane.name }}</option>
        </select>
      </div>
      <div class="tef__override">
        <button
          v-if="inherited && !overridden.includes('title')"
          type="button"
          class="nl-btn nl-btn--xs nl-btn--ghost"
          :aria-label="label('覆寫標題', 'Override title')"
          @click="emit('override', 'title')"
        >{{ label('覆寫', 'Override') }}</button>
        <button
          v-if="inherited && overridden.includes('title')"
          type="button"
          class="nl-btn nl-btn--xs nl-btn--ghost"
          :aria-label="label('還原標題', 'Revert title')"
          @click="emit('revert', 'title')"
        >{{ label('還原', 'Revert') }}</button>
      </div>
    </header>

    <SideTabs
      v-model="tab"
      :tabs="tabs"
      :label="label('事件面板分頁', 'Event panel tabs')"
      :id-prefix="`${uid}-tab`"
      :panel-id="`${uid}-panel`"
    />

    <div
      :id="`${uid}-panel`"
      class="tef__panel"
      role="tabpanel"
      :aria-labelledby="`${uid}-tab-${tab}`"
    >
    <!--
      The event's time is pinned above what scrolls, drawn like a dimension line: how long it lasts on the
      line, its dates under the line's ends. It stays in sight while either end is edited.
    -->
    <div
      v-if="onSummary"
      class="tef__span"
      :class="[`tef__span--${spanKind}`, { 'tef__span--error': invalid('start') || invalid('end') }]"
      role="group"
      :aria-label="label('時間', 'Time')"
    >
      <p v-if="spanKind === 'range'" class="tef__elapsed tef__span-line" aria-live="polite">{{ elapsedShown }}</p>
      <div class="tef__bar">
        <span v-if="spanKind === 'point'" class="tef__mark" aria-hidden="true" />
        <span class="tef__date">{{ spanKind === 'none' ? label('未排程', 'Unscheduled') : shownDate(draft.start) }}</span>
        <span v-if="spanKind === 'range'" class="tef__date">{{ shownDate(draft.end) }}</span>
        <span v-else class="tef__span-note" aria-live="polite">{{ spanText }}</span>
      </div>
    </div>
    <div class="tef__scroll">
    <div v-if="mode === 'create' && onSummary" class="nl-field">
      <label class="nl-label" :for="`${uid}-calendar`">{{ label('曆法', 'Calendar') }}</label>
      <CalendarSelect :id="`${uid}-calendar`" :model-value="draft.rulesetId" @update:model-value="setCalendar" />
    </div>

    <fieldset v-if="onSummary" class="tef__dates" :class="{ 'nl-field--error': invalid('start') || invalid('end') }">
      <VisualDateRange
        v-if="ruleset"
        class="tef__range"
        stacked
        :model-value="range"
        :ruleset="ruleset"
        :disabled="locked('start')"
        :invalid-start="invalid('start')"
        :invalid-end="invalid('end')"
        :dock-to="dockTo"
        @update:model-value="setRange"
      >
        <template #between>
          <hr class="tef__split" />
        </template>
      </VisualDateRange>
      <div class="tef__override">
        <button
          v-if="inherited && !overridden.includes('start')"
          type="button"
          class="nl-btn nl-btn--xs nl-btn--ghost"
          :aria-label="label('覆寫日期', 'Override dates')"
          @click="emit('override', 'start')"
        >{{ label('覆寫', 'Override') }}</button>
        <button
          v-if="inherited && overridden.includes('start')"
          type="button"
          class="nl-btn nl-btn--xs nl-btn--ghost"
          :aria-label="label('還原日期', 'Revert dates')"
          @click="emit('revert', 'start')"
        >{{ label('還原', 'Revert') }}</button>
      </div>
    </fieldset>

    <slot v-if="tab === 'links'" name="links" />
    </div>
    </div>

    <p v-if="mode === 'create'" class="tef__hint">{{ label('Enter 建立 · Esc 取消', 'Enter create · Esc cancel') }}</p>
    <footer v-if="mode === 'create' || (!isView && dirty)" class="tef__foot">
      <button type="button" class="nl-btn nl-btn--sm nl-btn--secondary" @click="emit('cancel')">
        {{ label('取消', 'Cancel') }}
      </button>
      <button type="submit" class="nl-btn nl-btn--sm nl-btn--primary">{{ submitLabel }}</button>
    </footer>

    <div v-if="mode !== 'create' && (entryPath || deletable)" class="tef__actions">
      <button v-if="entryPath" type="button" class="nl-btn nl-btn--sm nl-btn--ghost" @click="emit('entry')">{{ label('前往事件條目', 'Go to event entry') }}</button>
      <button v-if="deletable" type="button" class="nl-btn nl-btn--sm nl-btn--ghost tef__remove" @click="emit('delete')">{{ label('刪除事件', 'Delete event') }}</button>
    </div>

  </form>
</template>

<style scoped>
/* The clip reaches 10px past each side (padding undone by margin), so the name field, which sits 7px out to line its
   text up with the rows below, keeps its border and focus ring. */
.tef { display: flex; flex: 1 1 auto; flex-direction: column; gap: var(--space-3); min-width: 0; min-height: 0; margin-inline: -10px; padding-inline: 10px; overflow-x: hidden; }
.tef > * { max-width: 100%; min-width: 0; box-sizing: border-box; }
.tef__lane { display: flex; align-items: center; gap: var(--space-2); min-width: 0; }
.tef__lane .nl-input { flex: 1; min-width: 0; }
/* Only the tab content scrolls, so the head, the tabs, Save and the actions stay in place. */
.tef__panel { display: flex; flex: 1 1 auto; flex-direction: column; gap: var(--space-3); min-width: 0; min-height: 0; }
.tef__scroll { display: flex; flex: 1 1 auto; flex-direction: column; gap: var(--space-3); min-width: 0; min-height: 0; overflow-y: auto; }
.tef__panel > *, .tef__scroll > * { max-width: 100%; min-width: 0; box-sizing: border-box; }
/* Section and field names stand out from the values and the pickers' own captions. */
.tef .nl-label { color: var(--ink); font-size: 13px; font-weight: 600; }
.tef__range { flex: 1 0 auto; }
/* How long the event lasts, centred on the pinned block's line, with a rule on each side. */
.tef__elapsed { display: flex; align-items: center; gap: var(--space-2); color: var(--ink); font-size: 13px; font-weight: 600; line-height: 18px; text-align: center; }
.tef__elapsed::before, .tef__elapsed::after { content: ''; flex: 1; border-top: 1px solid var(--border); }
.tef__dates { display: flex; flex: 1 0 auto; flex-direction: column; gap: var(--space-2); min-width: 0; margin: 0; padding: 0; border: 0; }
.tef__override { display: flex; justify-content: flex-end; }
.tef__hint { margin: 0; color: var(--ink-muted); font-size: 12px; line-height: 16px; }
.tef__foot { display: flex; justify-content: flex-end; gap: var(--space-2); }
.tef__foot .nl-btn { min-width: 96px; }
.tef__panel > .nl-field, .tef__dates .nl-field { width: 100%; }
.tef .nl-input { width: 100%; box-sizing: border-box; }

/* The name heads the panel: it reads as a heading and shows its field only on hover and focus. */
.tef__id { display: grid; gap: var(--space-1); }
.tef__name-row { display: flex; align-items: center; gap: var(--space-2); min-width: 0; }
.tef__name { flex: 1; min-width: 0; box-sizing: border-box; height: 36px; margin-left: -7px; padding: 0 6px; border: 1px solid transparent; border-radius: var(--radius-md); background: transparent; color: var(--ink); font: inherit; font-size: 18px; font-weight: 600; line-height: 26px; text-overflow: ellipsis; }
.tef__name::placeholder { color: var(--ink-muted); font-weight: 500; }
.tef__name:hover:not(:disabled) { border-color: var(--border); }
.tef__name:focus-visible { border-color: var(--focus-ring); outline: 2px solid var(--focus-ring); outline-offset: 0; }
.tef__name[aria-invalid='true'] { border-color: var(--danger); }
.tef__name:disabled { color: var(--ink); }
.tef__lane--quiet .nl-input { height: 28px; margin-left: -1px; padding-left: 6px; border-color: transparent; background-color: transparent; color: var(--ink-muted); font-size: 13px; }
.tef__lane--quiet .nl-input:hover:not(:disabled) { border-color: var(--border); }

/* The time, drawn as the timeline draws the event: a tinted bar with accent ends, or a point's mark. */
.tef__span { display: grid; gap: 2px; flex: none; box-sizing: border-box; width: 100%; padding: 6px 10px; border: 1px solid var(--border-strong); border-radius: var(--radius-md); background: var(--surface-3); color: var(--ink); }
.tef__span--range { border-left: 2px solid var(--accent); border-right: 2px solid var(--accent); background: var(--accent-tint); }
.tef__span--none { border-style: dashed; color: var(--ink-muted); }
.tef__span--error, .tef__span--range.tef__span--error { border-color: var(--danger); }
.tef__span-line { min-height: 18px; font-size: 12px; }
.tef__span-line::before, .tef__span-line::after { border-top-color: var(--accent); }
.tef__bar { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); min-height: 18px; }
.tef__mark { flex: none; width: 4px; height: 14px; border-radius: 1px; background: var(--accent); }
.tef__span--point .tef__date { margin-right: auto; }
.tef__date { font-family: var(--font-mono); font-size: 11px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.tef__span--none .tef__date { font-family: inherit; font-size: 12px; }
.tef__span-note { min-width: 0; color: var(--ink-muted); font-size: 12px; line-height: 16px; text-align: right; }
.tef__split { width: 100%; margin: 0; border: 0; border-top: 1px solid var(--border); }

/* The entry and deleting are quiet actions at the foot. */
.tef__actions { display: flex; flex: none; justify-content: space-between; gap: var(--space-2); padding-top: var(--space-2); border-top: 1px solid var(--border); }
.tef__remove { color: var(--ink-muted); }
.tef__remove:hover { color: var(--danger); }
</style>
