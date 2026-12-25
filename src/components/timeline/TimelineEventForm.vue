<script setup lang="ts">
import { computed, onMounted, ref, useId, watch } from 'vue'
import { ChevronDown, ChevronRight } from 'lucide-vue-next'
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
  /** `field` is the place field's current name, which the author may have changed. */
  place?: { name: string; path: string; field?: string | null } | null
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
  locationEntryId: ['地點', 'Location'],
  sceneId: ['對應稿件', 'Scene'],
  description: ['描述', 'Description'],
  image: ['圖片', 'Image'],
  participants: ['參與者', 'Participants'],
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

function fieldClass(field: EventField) {
  return { 'nl-field--error': invalid(field) }
}

/**
 * Data: title, lane and the dates as text. Links: what this event is linked to, then a search to add more; a new
 * event has none until it is created. Time: start above end, the time between them in the middle.
 */
type Tab = 'data' | 'links' | 'time'
const tab = ref<Tab>('data')
const tabs = computed(() => {
  const links = { id: 'links' as const, label: label('連結', 'Links'), disabledReason: props.mode === 'create' ? label('建立事件後才能連結', 'Create the event first to link it') : undefined }
  // The summary holds the time too, so links, which can grow without end, get the only other tab.
  if (design.value === 'summary') return [{ id: 'data' as const, label: label('摘要', 'Summary') }, links]
  return [{ id: 'data' as const, label: label('資料', 'Data') }, links, { id: 'time' as const, label: label('時間', 'Time') }]
})
watch(
  () => props.mode,
  (mode) => {
    if (mode === 'create') tab.value = 'data'
  },
  { immediate: true },
)
// A flagged field is shown, on the tab that holds it.
watch(
  () => props.invalidField,
  (field) => {
    if (field === 'start' || field === 'end') {
      tab.value = design.value === 'tabs' ? 'time' : 'data'
      timeOpen.value = true
    }
    else if (field === 'title' || field === 'laneId') tab.value = 'data'
  },
)

/**
 * shortcut: a prototype switch between the current tabs, A (one page, no tabs) and B (tabs under a summary), kept
 * in localStorage and shown only in a dev build. Drop it once the author picks one.
 */
type PanelDesign = 'tabs' | 'page' | 'summary'
const DESIGN_KEY = 'timelinePanelDesignV1'
const DESIGNS: readonly PanelDesign[] = ['tabs', 'page', 'summary']
const stored = localStorage.getItem(DESIGN_KEY) as PanelDesign | null
const design = ref<PanelDesign>(stored && DESIGNS.includes(stored) ? stored : import.meta.env.MODE === 'test' ? 'tabs' : 'summary')
watch(design, (value) => {
  localStorage.setItem(DESIGN_KEY, value)
  if (value === 'summary' && tab.value === 'time') tab.value = 'data'
})
const showDesignSwitch = import.meta.env.DEV && import.meta.env.MODE !== 'test'
const designChoices = computed(() => [
  { value: 'tabs' as const, label: label('現行', 'Current') },
  { value: 'page' as const, label: label('A 單頁', 'A page') },
  { value: 'summary' as const, label: label('B 摘要', 'B summary') },
])
/** In A and B the date editor opens under the time bar; in the current design it has its own tab. */
const timeOpen = ref(true)
const showDates = computed(() => (design.value === 'tabs' ? tab.value === 'time' : onData.value && timeOpen.value))
const onData = computed(() => design.value === 'page' || tab.value === 'data')
function openTime() {
  timeOpen.value = !timeOpen.value
}
const spanKind = computed(() => (!toDate(props.draft.start) ? 'none' : toDate(props.draft.end) ? 'range' : 'point'))
const spanText = computed(() => (spanKind.value === 'range' ? elapsedShown.value : spanKind.value === 'point' ? label('時間點', 'A point in time') : label('還沒有開始時間', 'No start yet')))

function shownDate(parts: DateDraft): string {
  const date = cut(parts)
  return date ? formatDate(date) : '—'
}

const elapsedShown = computed(() => {
  const start = toDate(props.draft.start)
  if (!start || !ruleset.value) return ''
  const end = toDate(props.draft.end)
  if (!end) return label('沒有結束時間', 'No end')
  const text = elapsedText(start, end, ruleset.value, props.draft.precision ?? toInput(props.draft, props.draft.rulesetId).precision)
  return text ? label(`經過 ${text[0]}`, `${text[1]} between`) : ''
})
</script>

<template>
  <form class="tef" novalidate @submit.prevent="emit('submit')" @keydown.esc.prevent="emit('cancel')">
    <header v-if="design === 'tabs'" class="tef__head">
      <OriginBadge v-if="inherited" origin="group" />
      <span class="tef__mode">{{ mode === 'create' ? label('新增事件', 'New event') : label('事件', 'Event') }}</span>
      <button v-if="mode !== 'create' && deletable" type="button" class="nl-btn nl-btn--sm nl-btn--ghost tef__delete" @click="emit('delete')">
        {{ label('刪除', 'Delete') }}
      </button>
    </header>

    <!-- The event's name heads the panel, with its lane under it. -->
    <header v-else class="tef__id">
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
      v-if="design !== 'page'"
      v-model="tab"
      :tabs="tabs"
      :label="label('事件面板分頁', 'Event panel tabs')"
      :id-prefix="`${uid}-tab`"
      :panel-id="`${uid}-panel`"
    />

    <div
      :id="`${uid}-panel`"
      class="tef__panel"
      :role="design === 'page' ? undefined : 'tabpanel'"
      :aria-labelledby="design === 'page' ? undefined : `${uid}-tab-${tab}`"
    >
    <template v-if="design === 'tabs' && tab === 'data'">
    <div class="nl-field" :class="fieldClass('title')">
      <label class="nl-label" :for="`${uid}-title`">{{ fieldName('title') }}</label>
      <input
        :id="`${uid}-title`"
        class="nl-input"
        type="text"
        autofocus
        :value="draft.title"
        :disabled="locked('title')"
        :aria-invalid="invalid('title')"
        @input="setTitle($event)"
      />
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
    </div>


    <div v-if="mode === 'create'" class="nl-field">
      <label class="nl-label" :for="`${uid}-calendar`">{{ label('曆法', 'Calendar') }}</label>
      <CalendarSelect :id="`${uid}-calendar`" :model-value="draft.rulesetId" @update:model-value="setCalendar" />
    </div>

    <div class="nl-field">
      <label class="nl-label" :for="`${uid}-lane`">{{ fieldName('laneId') }}</label>
      <div class="tef__lane">
        <LaneMark v-if="draftLane" :lane="draftLane" />
        <select
          :id="`${uid}-lane`"
          class="nl-input"
          :value="draft.laneId ?? ''"
          :disabled="locked('laneId')"
          @change="setLane($event)"
        >
          <option value="">{{ label('未分軌', 'No lane') }}</option>
          <option v-for="lane in calendarLanes" :key="lane.id" :value="lane.id">{{ lane.name }}</option>
        </select>
      </div>
    </div>

    <dl class="tef__when">
      <dt>{{ fieldName('start') }}</dt>
      <dd>{{ shownDate(draft.start) }}</dd>
      <dt>{{ fieldName('end') }}</dt>
      <dd>{{ shownDate(draft.end) }}</dd>
    </dl>

    </template>

    <div v-if="design !== 'tabs' && mode === 'create' && onData" class="nl-field">
      <label class="nl-label" :for="`${uid}-calendar`">{{ label('曆法', 'Calendar') }}</label>
      <CalendarSelect :id="`${uid}-calendar`" :model-value="draft.rulesetId" @update:model-value="setCalendar" />
    </div>

    <!-- The event's time drawn as the timeline draws it, its dates at its ends. A click opens the date editor. -->
    <button
      v-if="design !== 'tabs' && onData"
      type="button"
      class="tef__span"
      :class="[`tef__span--${spanKind}`, { 'tef__span--error': invalid('start') || invalid('end') }]"
      :aria-expanded="timeOpen"
      @click="openTime"
    >
      <span class="tef__bar" aria-hidden="true">
        <span v-if="spanKind === 'point'" class="tef__mark" />
        <span class="tef__date">{{ spanKind === 'none' ? label('未排程', 'Unscheduled') : shownDate(draft.start) }}</span>
        <span v-if="spanKind === 'range'" class="tef__date">{{ shownDate(draft.end) }}</span>
      </span>
      <span class="tef__span-meta">
        <span>{{ timeOpen && spanKind === 'range' ? '' : spanText }}</span>
        <span class="tef__span-open">
          {{ timeOpen ? label('收起', 'Close') : label('編輯時間', 'Edit time') }}
          <ChevronDown :size="14" aria-hidden="true" :class="{ 'tef__chev--open': timeOpen }" />
        </span>
      </span>
    </button>

    <!-- In A and B the editor folds under the time bar. It stays mounted, so its wheels follow the fold. -->
    <div
      v-if="design === 'tabs' ? showDates : onData"
      class="tef__fold"
      :class="{ 'is-open': design === 'tabs' || timeOpen, 'tef__fold--tab': design === 'tabs' }"
      :inert="(design !== 'tabs' && !timeOpen) || undefined"
    >
    <div class="tef__fold-in">
    <fieldset class="tef__dates" :class="{ 'nl-field--error': invalid('start') || invalid('end') }">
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
          <p class="tef__elapsed" aria-live="polite">{{ elapsedShown }}</p>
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
    </div>
    </div>

    <RouterLink v-if="design !== 'tabs' && onData && place" class="tef__row" :to="place.path">
      <span class="tef__row-key" :title="place.field ?? undefined">{{ place.field || label('地點', 'Place') }}</span>
      <span class="tef__row-value">{{ place.name }}</span>
      <ChevronRight :size="14" aria-hidden="true" />
    </RouterLink>

    <slot v-if="design === 'page' ? mode !== 'create' : tab === 'links'" name="links" />
    <section
      v-if="design === 'page' && mode === 'create'"
      class="tef__locked nl-locked"
      aria-disabled="true"
      inert
    >
      <h3 class="tef__locked-title">{{ label('連結', 'Links') }}</h3>
      <p>{{ label('建立事件後才能連結', 'Create the event first to link it') }}</p>
    </section>
    </div>

    <p v-if="mode === 'create'" class="tef__hint">{{ label('Enter 建立 · Esc 取消', 'Enter create · Esc cancel') }}</p>
    <footer v-if="mode === 'create' || (!isView && dirty)" class="tef__foot">
      <button type="button" class="nl-btn nl-btn--sm nl-btn--secondary" @click="emit('cancel')">
        {{ label('取消', 'Cancel') }}
      </button>
      <button type="submit" class="nl-btn nl-btn--sm nl-btn--primary">{{ submitLabel }}</button>
    </footer>

    <!-- Pinned under the tabs: the event's own entry, then the entry of its place. -->
    <nav v-if="design === 'tabs' && mode !== 'create' && (entryPath || place)" class="tef__goto" :aria-label="label('前往條目', 'Go to entries')">
      <button v-if="entryPath" type="button" class="tef__link" @click="emit('entry')">{{ label('前往事件條目', 'Go to event entry') }}</button>
      <RouterLink v-if="place" class="tef__link" :to="place.path" :title="place.name">{{ label('前往事件地點條目', 'Go to event place entry') }}</RouterLink>
    </nav>
    <div v-if="design !== 'tabs' && mode !== 'create' && (entryPath || deletable)" class="tef__actions">
      <button v-if="entryPath" type="button" class="nl-btn nl-btn--sm nl-btn--ghost" @click="emit('entry')">{{ label('前往事件條目', 'Go to event entry') }}</button>
      <button v-if="deletable" type="button" class="nl-btn nl-btn--sm nl-btn--ghost tef__remove" @click="emit('delete')">{{ label('刪除事件', 'Delete event') }}</button>
    </div>

    <div v-if="showDesignSwitch" class="nl-seg tef__dev" role="radiogroup" :aria-label="label('面板設計（開發用）', 'Panel design (dev only)')">
      <button
        v-for="c in designChoices"
        :key="c.value"
        type="button"
        role="radio"
        class="nl-seg__item"
        :aria-checked="design === c.value"
        @click="design = c.value"
      >{{ c.label }}</button>
    </div>
  </form>
</template>

<style scoped>
.tef { display: flex; flex: 1 1 auto; flex-direction: column; gap: var(--space-3); min-width: 0; min-height: 0; overflow-x: hidden; }
.tef > * { max-width: 100%; min-width: 0; box-sizing: border-box; }
.tef__lane { display: flex; align-items: center; gap: var(--space-2); min-width: 0; }
.tef__lane .nl-input { flex: 1; min-width: 0; }
.tef__head { display: flex; align-items: center; gap: var(--space-1); min-height: var(--control-sm); }
.tef__mode { flex: 1 0 auto; font-size: 13px; font-weight: 600; color: var(--ink); white-space: nowrap; }
.tef__delete { color: var(--danger); }
/* Only the tab content scrolls, so the head, the tabs, Save and the entry links stay in place. */
.tef__panel { display: flex; flex: 1 1 auto; flex-direction: column; gap: var(--space-3); min-width: 0; min-height: 0; overflow-y: auto; }
.tef__panel > * { max-width: 100%; min-width: 0; box-sizing: border-box; }
.tef__when { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: var(--space-1) var(--space-3); margin: 0; font-size: 12px; line-height: 18px; }
.tef__when dt { color: var(--ink); font-size: 13px; font-weight: 600; }
/* Section and field names stand out from the values and the pickers' own captions. */
.tef .nl-label { color: var(--ink); font-size: 13px; font-weight: 600; }
.tef__range { flex: 1 0 auto; }
.tef__goto { display: grid; flex: none; gap: var(--space-2); }
.tef__link { display: flex; align-items: center; justify-content: center; height: 32px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface-1); color: var(--ink); font: inherit; font-size: 14px; font-weight: 500; text-decoration: none; cursor: pointer; }
.tef__link:hover { border-color: var(--border-strong); }
.tef__link:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.tef__when dd { margin: 0; color: var(--ink); font-family: var(--font-mono); font-size: 11px; }
/* The time between the two pickers, centred in the space left between them, with a rule on each side. */
.tef__elapsed { display: flex; align-items: center; gap: var(--space-2); margin: auto 0; color: var(--ink); font-size: 13px; font-weight: 600; line-height: 18px; text-align: center; }
.tef__elapsed::before, .tef__elapsed::after { content: ''; flex: 1; border-top: 1px solid var(--border); }
.tef__dates { display: flex; flex: 1 0 auto; flex-direction: column; gap: var(--space-2); min-width: 0; margin: 0; padding: 0; border: 0; }
.tef__override { display: flex; justify-content: flex-end; }
.tef__hint { margin: 0; color: var(--ink-muted); font-size: 12px; line-height: 16px; }
.tef__foot { display: flex; justify-content: flex-end; gap: var(--space-2); }
.tef__head .nl-btn { min-width: 76px; }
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
.tef__span { display: grid; gap: 6px; width: 100%; padding: 0; border: 0; background: none; color: var(--ink); font: inherit; text-align: left; cursor: pointer; }
.tef__span:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--radius-md); }
.tef__bar { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); box-sizing: border-box; height: 28px; padding: 0 10px; border: 1px solid var(--border-strong); border-radius: var(--radius-md); background: var(--surface-3); }
.tef__span--range .tef__bar { border-left: 2px solid var(--accent); border-right: 2px solid var(--accent); background: var(--accent-tint); }
.tef__span--point .tef__bar { justify-content: flex-start; }
.tef__span--none .tef__bar { border-style: dashed; color: var(--ink-muted); }
.tef__span--none .tef__date { font-family: inherit; font-size: 12px; }
.tef__span--error .tef__bar { border-color: var(--danger); }
.tef__span:hover .tef__bar { border-color: var(--ink); }
.tef__span--range:hover .tef__bar { border-left-color: var(--accent); border-right-color: var(--accent); }
.tef__mark { flex: none; width: 4px; height: 14px; border-radius: 1px; background: var(--accent); }
.tef__date { font-family: var(--font-mono); font-size: 11px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.tef__span-meta { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); color: var(--ink-muted); font-size: 12px; line-height: 16px; }
.tef__span-open { display: inline-flex; align-items: center; gap: 2px; color: var(--ink); }
.tef__chev--open { transform: rotate(180deg); }

/* A summary row that opens what it names. */
.tef__row { display: flex; align-items: center; gap: var(--space-3); min-height: 32px; padding: 0 var(--space-2); margin: 0 calc(-1 * var(--space-2)); border: 0; border-radius: var(--radius-md); background: none; color: var(--ink); font: inherit; font-size: 13px; text-align: left; text-decoration: none; cursor: pointer; }
.tef__row:hover { background: var(--surface-0); }
.tef__row:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 0; }
.tef__row-key { flex: none; min-width: 3em; max-width: 7em; overflow: hidden; color: var(--ink-muted); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.tef__row-value { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tef__locked { display: grid; gap: var(--space-1); padding-top: var(--space-3); border-top: 1px solid var(--border); }
.tef__locked-title { margin: 0; font-size: 13px; font-weight: 600; }
.tef__locked p { margin: 0; font-size: 12px; }

/* The entry and deleting are quiet actions at the foot, out of the heading. */
.tef__actions { display: flex; flex: none; justify-content: space-between; gap: var(--space-2); padding-top: var(--space-2); border-top: 1px solid var(--border); }
.tef__remove { color: var(--ink-muted); }
.tef__remove:hover { color: var(--danger); }
.tef__dev { flex: none; align-self: center; }
/* The date editor folds by its row height, so what is under it slides up with it. */
.tef__fold { display: grid; grid-template-rows: 0fr; min-width: 0; transition: grid-template-rows var(--dur-base) var(--ease-out), opacity var(--dur-base) var(--ease-out); opacity: 0; }
.tef__fold.is-open { grid-template-rows: 1fr; opacity: 1; }
.tef__fold--tab { flex: 1 0 auto; }
.tef__fold-in { display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden; }
@media (prefers-reduced-motion: no-preference) { .tef__chev--open, .tef__span-open svg { transition: transform var(--dur-snap) var(--ease-out); } }
</style>
