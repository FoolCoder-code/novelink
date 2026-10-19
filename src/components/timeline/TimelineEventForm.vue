<script setup lang="ts">
import { computed, useId } from 'vue'
import type { Lane } from '@/api/timeline'
import DateDraftInput from '@/components/DateDraftInput.vue'
import LaneMark from '@/components/timeline/LaneMark.vue'
import OriginBadge from '@/components/OriginBadge.vue'
import { useLabel } from '@/i18n/label'
import type { DateDraft, EventDraft, EventField } from '@/timeline/draft'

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

const dateSides = ['start', 'end'] as const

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

function setDate(side: 'start' | 'end', value: DateDraft) {
  Object.assign(props.draft[side], value)
  props.draft.precision = null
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
      <span v-if="mode === 'create'" class="nl-tag">{{ label('草稿', 'DRAFT') }}</span>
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

    <fieldset class="tef__dates" :class="{ 'nl-field--error': invalid('start') || invalid('end') }">
      <legend class="nl-label">{{ fieldName('start') }} / {{ fieldName('end') }}</legend>
      <div class="tef__range">
        <DateDraftInput
          v-for="side in dateSides"
          :key="side"
          :model-value="draft[side]"
          :name="fieldName(side)"
          :disabled="locked(side)"
          :invalid="invalid(side)"
          @update:model-value="setDate(side, $event)"
        />
      </div>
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
          <option v-for="lane in lanes" :key="lane.id" :value="lane.id">{{ lane.name }}</option>
        </select>
      </div>
    </div>

    <p v-if="mode === 'create'" class="tef__hint">{{ label('Enter 建立 · Esc 取消', 'Enter create · Esc cancel') }}</p>
    <footer v-if="!isView" class="tef__foot">
      <button type="button" class="nl-btn nl-btn--sm nl-btn--secondary" @click="emit('cancel')">
        {{ label('取消', 'Cancel') }}
      </button>
      <button type="submit" class="nl-btn nl-btn--sm nl-btn--primary">{{ submitLabel }}</button>
    </footer>
  </form>
</template>

<style scoped>
.tef { display: grid; gap: var(--space-3); align-content: start; }
.tef__lane { display: flex; align-items: center; gap: var(--space-2); }
.tef__lane .nl-input { flex: 1; min-width: 0; }
.tef__head { display: flex; align-items: center; gap: var(--space-2); }
.tef__mode { flex: 1; font-size: 13px; font-weight: 600; color: var(--ink); }
.tef__delete { color: var(--danger); }
.tef__dates { display: grid; gap: var(--space-2); margin: 0; padding: 0; border: 0; }
.tef__range { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-3); }
.tef__range :deep(.tef__num) { appearance: textfield; -moz-appearance: textfield; }
.tef__range :deep(.tef__num)::-webkit-inner-spin-button, .tef__range :deep(.tef__num)::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
.tef__override { display: flex; justify-content: flex-end; }
.tef__hint { margin: 0; color: var(--ink-muted); font-size: 12px; line-height: 16px; }
.tef__foot { display: flex; justify-content: flex-end; gap: var(--space-2); }
.tef > .nl-field, .tef__dates .nl-field { width: 100%; }
.tef .nl-input { width: 100%; }
</style>
