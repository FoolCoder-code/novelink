<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import type { SlotKind } from '@/api/world'
import type {
  Choice,
  DateOptions,
  ImageOptions,
  ListOptions,
  NumberOptions,
  Options,
  RelationOptions,
  SelectOptions,
  SubField,
  TableOptions,
} from '@/db/slots'
import { useLabel } from '@/i18n/label'
import ChoicesEditor from './ChoicesEditor.vue'
import DateOptionsEditor from './DateOptionsEditor.vue'
import RelationEditor from './RelationEditor.vue'
import SegControl from './SegControl.vue'
import SubFieldsEditor from './SubFieldsEditor.vue'

export interface TypeChoice {
  id: string
  name: string
}

const props = defineProps<{
  kind: SlotKind
  options: Options
  /** Types a RELATION slot can point at. */
  typeChoices?: TypeChoice[]
  disabled?: boolean
  /** Relation settings a system field fixes. */
  lockedFields?: (keyof RelationOptions)[]
}>()

const emit = defineEmits<{ 'update:options': [options: Options] }>()

const label = useLabel()

const uid = useId()

function emitOptions(next: Options) {
  if (props.disabled) return
  emit('update:options', next)
}

const numberOptions = computed(() => props.options as NumberOptions)
const imageOptions = computed(() => props.options as ImageOptions)
const dateOptions = computed(() => props.options as DateOptions)
const selectChoices = computed(() => (props.options as SelectOptions).choices)
const relationOptions = computed(() => props.options as RelationOptions)

function setChoices(choices: Choice[]) {
  emitOptions({ choices })
}

const listFields = computed(() => (props.options as ListOptions).itemFields)
const tableOptions = computed(() => props.options as TableOptions)

function setListFields(itemFields: SubField[]) {
  emitOptions({ itemFields })
}

function setColumns(columns: SubField[]) {
  emitOptions({ ...tableOptions.value, columns })
}

const viewItems = computed(() => [
  { value: 'table', label: label('表格', 'Table') },
  { value: 'list', label: label('清單', 'List') },
  { value: 'cards', label: label('卡片', 'Cards') },
])

function setDefaultView(view: string) {
  emitOptions({ ...tableOptions.value, defaultView: view as TableOptions['defaultView'] })
}

// Drafts keep invalid or half-typed text visible while the prop stays valid.
const minDraft = ref('')
const maxDraft = ref('')
const unitDraft = ref('')

function numberText(value: number | null) {
  return value == null ? '' : String(value)
}

/** Returns the number, null for empty, or undefined for invalid text. */
function parseNumber(text: string): number | null | undefined {
  const trimmed = text.trim()
  if (trimmed === '') return null
  const value = Number(trimmed)
  return Number.isFinite(value) ? value : undefined
}

function syncDraft(draft: { value: string }, value: number | null) {
  if (parseNumber(draft.value) !== value) draft.value = numberText(value)
}

watch(
  () => numberOptions.value.min,
  (min) => syncDraft(minDraft, min),
  { immediate: true },
)
watch(
  () => numberOptions.value.max,
  (max) => syncDraft(maxDraft, max),
  { immediate: true },
)
watch(
  () => numberOptions.value.unit,
  (unit) => {
    if ((unitDraft.value.trim() || null) !== unit) unitDraft.value = unit ?? ''
  },
  { immediate: true },
)

const minValue = computed(() => parseNumber(minDraft.value))
const maxValue = computed(() => parseNumber(maxDraft.value))
const minInvalid = computed(() => minValue.value === undefined)
const maxInvalid = computed(() => maxValue.value === undefined)
const rangeInvalid = computed(() => {
  const min = minValue.value
  const max = maxValue.value
  return typeof min === 'number' && typeof max === 'number' && min > max
})

const ids = {
  integer: `${uid}-integer`,
  integerLabel: `${uid}-integer-label`,
  min: `${uid}-min`,
  max: `${uid}-max`,
  unit: `${uid}-unit`,
  minErr: `${uid}-min-err`,
  maxErr: `${uid}-max-err`,
  rangeErr: `${uid}-range-err`,
}

function setInteger() {
  emitOptions({ ...numberOptions.value, integer: !numberOptions.value.integer })
}

function onMinInput(text: string) {
  minDraft.value = text
  const value = parseNumber(text)
  if (value === undefined || props.disabled) return
  emitOptions({ ...numberOptions.value, min: value })
}

function onMaxInput(text: string) {
  maxDraft.value = text
  const value = parseNumber(text)
  if (value === undefined || props.disabled) return
  emitOptions({ ...numberOptions.value, max: value })
}

function onUnitInput(text: string) {
  unitDraft.value = text
  emitOptions({ ...numberOptions.value, unit: text.trim() || null })
}

const imageItems = computed(() => [
  { value: 'single', label: label('單張', 'Single') },
  { value: 'multiple', label: label('多張', 'Multiple') },
])

function setImageMode(mode: string) {
  emitOptions({ ...imageOptions.value, multiple: mode === 'multiple' })
}

const hasNoOptions = computed(() => ['TEXT', 'LONG_TEXT', 'TAGS'].includes(props.kind))
</script>

<template>
  <div class="slot-opts">
    <template v-if="props.kind === 'NUMBER'">
      <div class="nl-switch">
        <button
          :id="ids.integer"
          type="button"
          role="switch"
          class="nl-switch__track"
          :aria-checked="numberOptions.integer"
          :aria-labelledby="ids.integerLabel"
          :disabled="disabled"
          @click="setInteger"
        />
        <span :id="ids.integerLabel">{{ label('整數', 'Integer') }}</span>
      </div>

      <div class="nl-field">
        <label class="nl-label" :for="ids.min">{{ label('最小值', 'Min') }}</label>
        <input
          :id="ids.min"
          class="nl-input"
          type="text"
          inputmode="decimal"
          :value="minDraft"
          :disabled="disabled"
          :aria-invalid="minInvalid || rangeInvalid || undefined"
          :aria-describedby="minInvalid ? ids.minErr : rangeInvalid ? ids.rangeErr : undefined"
          @input="onMinInput(($event.target as HTMLInputElement).value)"
        />
        <span v-if="minInvalid" :id="ids.minErr" class="slot-opts__error">{{ label('請輸入有效數字', 'Enter a valid number') }}</span>
      </div>

      <div class="nl-field">
        <label class="nl-label" :for="ids.max">{{ label('最大值', 'Max') }}</label>
        <input
          :id="ids.max"
          class="nl-input"
          type="text"
          inputmode="decimal"
          :value="maxDraft"
          :disabled="disabled"
          :aria-invalid="maxInvalid || rangeInvalid || undefined"
          :aria-describedby="maxInvalid ? ids.maxErr : rangeInvalid ? ids.rangeErr : undefined"
          @input="onMaxInput(($event.target as HTMLInputElement).value)"
        />
        <span v-if="maxInvalid" :id="ids.maxErr" class="slot-opts__error">{{ label('請輸入有效數字', 'Enter a valid number') }}</span>
        <span v-if="rangeInvalid" :id="ids.rangeErr" class="slot-opts__error">{{ label('最小值不可大於最大值', 'Min cannot be greater than max') }}</span>
      </div>

      <div class="nl-field">
        <label class="nl-label" :for="ids.unit">{{ label('單位', 'Unit') }}</label>
        <input
          :id="ids.unit"
          class="nl-input"
          type="text"
          :value="unitDraft"
          :disabled="disabled"
          @input="onUnitInput(($event.target as HTMLInputElement).value)"
        />
      </div>
    </template>

    <template v-else-if="props.kind === 'IMAGE'">
      <SegControl
        :label="label('數量', 'Count')"
        :items="imageItems"
        :model-value="imageOptions.multiple ? 'multiple' : 'single'"
        :disabled="disabled"
        @update:model-value="setImageMode"
      />
    </template>

    <DateOptionsEditor
      v-else-if="props.kind === 'DATE'"
      :options="dateOptions"
      :disabled="disabled"
      @update:options="emitOptions"
    />

    <ChoicesEditor
      v-else-if="props.kind === 'SELECT' || props.kind === 'MULTI_SELECT'"
      :choices="selectChoices"
      :disabled="disabled"
      @update:choices="setChoices"
    />

    <RelationEditor
      v-else-if="props.kind === 'RELATION'"
      :options="relationOptions"
      :type-choices="typeChoices ?? []"
      :disabled="disabled"
      :locked-fields="lockedFields"
      @update:options="emitOptions"
    />

    <template v-else-if="props.kind === 'LIST'">
      <span class="nl-label">{{ label('項目欄位', 'Item fields') }}</span>
      <SubFieldsEditor
        :label="label('項目欄位', 'Item fields')"
        :fields="listFields"
        :type-choices="typeChoices"
        :disabled="disabled"
        @update:fields="setListFields"
      />
    </template>

    <template v-else-if="props.kind === 'TABLE'">
      <span class="nl-label">{{ label('欄位', 'Columns') }}</span>
      <SubFieldsEditor
        :label="label('欄位', 'Columns')"
        :fields="tableOptions.columns"
        :type-choices="typeChoices"
        :disabled="disabled"
        @update:fields="setColumns"
      />
      <span class="nl-label">{{ label('預設檢視', 'Default view') }}</span>
      <SegControl
        :label="label('預設檢視', 'Default view')"
        :items="viewItems"
        :model-value="tableOptions.defaultView"
        :disabled="disabled"
        @update:model-value="setDefaultView"
      />
    </template>

    <p v-else-if="hasNoOptions" class="slot-opts__muted">{{ label('此類型沒有額外設定', 'No extra options') }}</p>
  </div>
</template>

<style scoped>
.slot-opts {
  display: grid;
  gap: 12px;
}

.slot-opts .nl-field {
  width: 100%;
}

.slot-opts__muted {
  margin: 0;
  font-size: 13px;
  color: var(--ink-muted);
}

.slot-opts__error {
  font-size: 12px;
  color: var(--danger);
}
</style>
