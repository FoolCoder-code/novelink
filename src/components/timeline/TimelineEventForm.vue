<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import type { Lane, Precision } from '@/api/timeline'
import OriginBadge from '@/components/OriginBadge.vue'
import { useLabel } from '@/i18n/label'
import type { DateDraft, EventDraft, EventField } from '@/timeline/draft'

export type EventFormMode = 'create' | 'edit' | 'view'

const props = defineProps<{
  draft: EventDraft
  mode: EventFormMode
  lanes: Lane[]
  entries: { id: string; name: string }[]
  scenes: { id: string; title: string }[]
  /** Scene links are hidden in a group window, where a group has no manuscript. */
  showScene: boolean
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

const precisions: { value: Precision; zh: string; en: string }[] = [
  { value: 'year', zh: '年', en: 'Year' },
  { value: 'month', zh: '月', en: 'Month' },
  { value: 'day', zh: '日', en: 'Day' },
  { value: 'hour', zh: '時', en: 'Hour' },
]

interface DatePart {
  key: keyof DateDraft
  zh: string
  en: string
  min: number
  max: number
  /** The value a step lands on when the part is still empty. */
  fallback: number
}

const dateSides = ['start', 'end'] as const
const dateParts: DatePart[] = [
  { key: 'year', zh: '年', en: 'Year', min: -99999, max: 99999, fallback: 0 },
  { key: 'month', zh: '月', en: 'Month', min: 1, max: 12, fallback: 1 },
  { key: 'day', zh: '日', en: 'Day', min: 1, max: 31, fallback: 1 },
  { key: 'hour', zh: '時', en: 'Hour', min: 0, max: 23, fallback: 0 },
]

const isView = computed(() => props.mode === 'view')
const submitLabel = computed(() => (props.mode === 'create' ? label('建立', 'Create') : label('儲存', 'Save')))

function locked(field: EventField): boolean {
  return isView.value || (props.inherited && !props.overridden.includes(field))
}

function fieldName(field: EventField): string {
  return label(...names[field])
}

function setNumber(target: DateDraft, key: keyof DateDraft, event: Event) {
  const raw = (event.target as HTMLInputElement).value
  target[key] = raw === '' ? null : Number(raw)
}

/** Steps one part and clamps it to its bounds. An empty part jumps to its fallback. */
function stepDate(target: DateDraft, part: DatePart, delta: number) {
  const current = target[part.key]
  target[part.key] = current === null ? part.fallback : Math.min(part.max, Math.max(part.min, current + delta))
}

function setTitle(event: Event) {
  props.draft.title = (event.target as HTMLInputElement).value
}

function setDescription(event: Event) {
  props.draft.description = (event.target as HTMLTextAreaElement).value || null
}

function setSelect(field: 'laneId' | 'sceneId' | 'locationEntryId', event: Event) {
  const value = (event.target as HTMLSelectElement).value
  props.draft[field] = value === '' ? null : value
}

function setPrecision(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  props.draft.precision = value === '' ? null : (value as Precision)
}

const pickerOpen = ref(false)
const candidates = computed(() => props.entries.filter((e) => !props.draft.participants.includes(e.id)))

function addParticipant(id: string) {
  if (!props.draft.participants.includes(id)) props.draft.participants.push(id)
  pickerOpen.value = false
}

function removeParticipant(id: string) {
  props.draft.participants.splice(props.draft.participants.indexOf(id), 1)
}

function entryName(id: string): string {
  return props.entries.find((e) => e.id === id)?.name ?? id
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
        <div v-for="side in dateSides" :key="side" class="tef__side">
          <span class="nl-label">{{ fieldName(side) }}</span>
          <div v-for="part in dateParts" :key="part.key" class="tef__part">
            <span class="tef__part-name">{{ label(part.zh, part.en) }}</span>
            <button
              type="button"
              class="nl-btn nl-btn--xs nl-btn--ghost tef__step"
              tabindex="-1"
              :aria-label="`${label('減少', 'Decrease')} ${fieldName(side)} ${label(part.zh, part.en)}`"
              :disabled="locked(side)"
              @click="stepDate(draft[side], part, -1)"
            >−</button>
            <input
              class="nl-input tef__num"
              type="number"
              inputmode="numeric"
              :min="part.min"
              :max="part.max"
              :aria-label="`${fieldName(side)} ${label(part.zh, part.en)}`"
              :value="draft[side][part.key] ?? ''"
              :disabled="locked(side)"
              :aria-invalid="invalid(side)"
              @input="setNumber(draft[side], part.key, $event)"
              @keydown.up.prevent="stepDate(draft[side], part, 1)"
              @keydown.down.prevent="stepDate(draft[side], part, -1)"
            />
            <button
              type="button"
              class="nl-btn nl-btn--xs nl-btn--ghost tef__step"
              tabindex="-1"
              :aria-label="`${label('增加', 'Increase')} ${fieldName(side)} ${label(part.zh, part.en)}`"
              :disabled="locked(side)"
              @click="stepDate(draft[side], part, 1)"
            >+</button>
          </div>
        </div>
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

    <div class="nl-field" :class="fieldClass('precision')">
      <label class="nl-label" :for="`${uid}-precision`">{{ fieldName('precision') }}</label>
      <select
        :id="`${uid}-precision`"
        class="nl-input"
        :value="draft.precision ?? ''"
        :disabled="locked('precision')"
        :aria-invalid="invalid('precision')"
        @change="setPrecision($event)"
      >
        <option value="">{{ label('依已填欄位', 'From filled fields') }}</option>
        <option v-for="p in precisions" :key="p.value" :value="p.value">{{ label(p.zh, p.en) }}</option>
      </select>
    </div>

    <div class="nl-field">
      <label class="nl-label" :for="`${uid}-lane`">{{ fieldName('laneId') }}</label>
      <select
        :id="`${uid}-lane`"
        class="nl-input"
        :value="draft.laneId ?? ''"
        :disabled="locked('laneId')"
        @change="setSelect('laneId', $event)"
      >
        <option value="">{{ label('（無軌道）', '(No lane)') }}</option>
        <option v-for="lane in lanes" :key="lane.id" :value="lane.id">{{ lane.name }}</option>
      </select>
    </div>

    <div class="nl-field">
      <span class="nl-label">{{ fieldName('participants') }}</span>
      <div class="tef__chips">
        <span v-for="id in draft.participants" :key="id" class="nl-pill">
          {{ entryName(id) }}
          <button
            v-if="!locked('participants')"
            type="button"
            class="nl-btn nl-btn--xs nl-btn--ghost"
            :aria-label="label(`移除 ${entryName(id)}`, `Remove ${entryName(id)}`)"
            @click="removeParticipant(id)"
          >×</button>
        </span>
        <div v-if="!locked('participants')" class="tef__picker" @keydown.esc.stop.prevent="pickerOpen = false">
          <button
            type="button"
            class="tef__add"
            aria-controls="tef-participant-options"
            :aria-expanded="pickerOpen"
            :aria-label="label('加入參與者', 'Add participant')"
            :disabled="candidates.length === 0"
            @click="pickerOpen = !pickerOpen"
          >{{ label('+ 加入', '+ Add') }}</button>
          <div v-if="pickerOpen" id="tef-participant-options" class="tef__options">
            <button
              v-for="entry in candidates"
              :key="entry.id"
              type="button"
              class="nl-btn nl-btn--xs nl-btn--ghost"
              @click="addParticipant(entry.id)"
            >{{ entry.name }}</button>
          </div>
        </div>
      </div>
    </div>

    <div v-if="showScene" class="nl-field">
      <label class="nl-label" :for="`${uid}-scene`">{{ fieldName('sceneId') }}</label>
      <select
        :id="`${uid}-scene`"
        class="nl-input"
        :value="draft.sceneId ?? ''"
        :disabled="locked('sceneId')"
        @change="setSelect('sceneId', $event)"
      >
        <option value="">{{ label('（未連結）', '(Not linked)') }}</option>
        <option v-for="scene in scenes" :key="scene.id" :value="scene.id">{{ scene.title }}</option>
      </select>
    </div>

    <div class="nl-field">
      <label class="nl-label" :for="`${uid}-desc`">{{ fieldName('description') }}</label>
      <textarea
        :id="`${uid}-desc`"
        class="nl-input tef__text"
        rows="4"
        :value="draft.description ?? ''"
        :disabled="locked('description')"
        @input="setDescription($event)"
      />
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
.tef__head { display: flex; align-items: center; gap: var(--space-2); }
.tef__mode { flex: 1; font-size: 13px; font-weight: 600; color: var(--ink); }
.tef__delete { color: var(--danger); }
.tef__dates { display: grid; gap: var(--space-2); margin: 0; padding: 0; border: 0; }
.tef__range { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-3); }
.tef__side { display: grid; gap: var(--space-1); align-content: start; min-width: 0; }
.tef__part { display: grid; grid-template-columns: auto 24px minmax(0, 1fr) 24px; align-items: center; gap: 4px; }
.tef__part-name { min-width: 2.5em; color: var(--ink-muted); font-size: 12px; }
.tef__step { width: 24px; min-width: 24px; padding: 0; }
.tef__num { width: 100%; min-width: 0; padding: 0 4px; text-align: center; font-family: var(--font-mono); font-size: 11px; appearance: textfield; -moz-appearance: textfield; }
.tef__num::-webkit-inner-spin-button, .tef__num::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
.tef__override { display: flex; justify-content: flex-end; }
.tef__chips { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.tef__picker { display: grid; gap: 6px; justify-items: start; }
.tef__add { height: 24px; padding: 0 8px; border: 1px dashed var(--border-strong); border-radius: var(--radius-full); background: transparent; color: var(--ink); font-size: 12px; cursor: pointer; }
.tef__add:disabled { color: var(--ink-disabled); cursor: default; }
.tef__options { display: flex; flex-wrap: wrap; gap: 6px; }
.tef__text { height: auto; padding: 8px 10px; resize: vertical; }
.tef__hint { margin: 0; color: var(--ink-muted); font-size: 12px; line-height: 16px; }
.tef__foot { display: flex; justify-content: flex-end; gap: var(--space-2); }
.tef > .nl-field, .tef__dates .nl-field { width: 100%; }
.tef .nl-input { width: 100%; }
</style>
