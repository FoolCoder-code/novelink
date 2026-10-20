<script setup lang="ts">
import { computed, onMounted, useId } from 'vue'
import type { Lane } from '@/api/timeline'
import VisualDateRange from '@/components/datepicker/VisualDateRange.vue'
import CalendarSelect from '@/components/timeline/CalendarSelect.vue'
import LaneMark from '@/components/timeline/LaneMark.vue'
import OriginBadge from '@/components/OriginBadge.vue'
import { DEFAULT_RULESET_ID, type DateRangeValue } from '@/db/slots'
import { useLabel } from '@/i18n/label'
import { useCalendarStore } from '@/stores/calendar'
import { useToastStore } from '@/stores/toast'
import { dateDraft, laneRulesetId, toDate, type EventDraft, type EventField } from '@/timeline/draft'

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
}>()

const emit = defineEmits<{
  submit: []
  cancel: []
  edit: []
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

const range = computed<DateRangeValue>(() => ({ start: toDate(props.draft.start), end: toDate(props.draft.end), precision: null }))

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
</script>

<template>
  <form class="tef" novalidate @submit.prevent="emit('submit')" @keydown.esc.prevent="emit('cancel')">
    <header class="tef__head">
      <OriginBadge v-if="inherited" origin="group" />
      <span class="tef__mode">{{ mode === 'create' ? label('新增事件', 'New event') : label('事件', 'Event') }}</span>
      <button
        v-if="entryPath && mode !== 'create'"
        type="button"
        class="nl-btn nl-btn--sm nl-btn--secondary"
        :aria-label="label('前往條目', 'Go to entry')"
        @click="emit('entry')"
      >
        {{ label('前往條目', 'Go to entry') }}
      </button>
      <button v-if="isView" type="button" class="nl-btn nl-btn--sm nl-btn--secondary" @click="emit('edit')">
        {{ label('編輯', 'Edit') }}
      </button>
      <button v-if="isView && deletable" type="button" class="nl-btn nl-btn--sm nl-btn--ghost tef__delete" @click="emit('delete')">
        {{ label('刪除', 'Delete') }}
      </button>
    </header>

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

    <slot />

    <p v-if="mode === 'create'" class="tef__hint">{{ label('Enter 建立 · Esc 取消', 'Enter create · Esc cancel') }}</p>
    <footer v-if="!isView" class="tef__foot">
      <button type="button" class="nl-btn nl-btn--sm nl-btn--secondary" @click="emit('cancel')">
        {{ label('取消', 'Cancel') }}
      </button>
      <button type="submit" class="nl-btn nl-btn--sm nl-btn--primary">{{ submitLabel }}</button>
    </footer>

    <hr class="tef__split" />
    <fieldset class="tef__dates" :class="{ 'nl-field--error': invalid('start') || invalid('end') }">
      <VisualDateRange
        v-if="ruleset"
        :model-value="range"
        :ruleset="ruleset"
        :disabled="locked('start')"
        :invalid-start="invalid('start')"
        :invalid-end="invalid('end')"
        :dock-to="dockTo"
        @update:model-value="setRange"
      />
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
  </form>
</template>

<style scoped>
.tef { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-3); align-content: start; min-width: 0; overflow-x: hidden; }
.tef > * { max-width: 100%; min-width: 0; box-sizing: border-box; }
.tef__lane { display: flex; align-items: center; gap: var(--space-2); min-width: 0; }
.tef__lane .nl-input { flex: 1; min-width: 0; }
.tef__head { display: flex; align-items: center; gap: var(--space-1); min-height: var(--control-sm); }
.tef__mode { flex: 1 0 auto; font-size: 13px; font-weight: 600; color: var(--ink); white-space: nowrap; }
.tef__delete { color: var(--danger); }
.tef__split { width: 100%; margin: 0; border: 0; border-top: 1px solid var(--border); }
.tef__dates { display: grid; gap: var(--space-2); min-width: 0; margin: 0; padding: 0; border: 0; }
.tef__override { display: flex; justify-content: flex-end; }
.tef__hint { margin: 0; color: var(--ink-muted); font-size: 12px; line-height: 16px; }
.tef__foot { display: flex; justify-content: flex-end; gap: var(--space-2); }
.tef__head .nl-btn { min-width: 76px; }
.tef__foot .nl-btn { min-width: 96px; }
.tef > .nl-field, .tef__dates .nl-field { width: 100%; }
.tef .nl-input { width: 100%; box-sizing: border-box; }
</style>
