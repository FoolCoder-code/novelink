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
import SubFieldsEditor from './SubFieldsEditor.vue'
import UiChoice from '@/ui/UiChoice.vue'
import UiField from '@/ui/UiField.vue'
import UiInput from '@/ui/UiInput.vue'
import UiSwitch from '@/ui/UiSwitch.vue'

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
      <div class="slot-opts__switch">
        <UiSwitch
          :id="ids.integer"
          :model-value="numberOptions.integer"
          :aria-labelledby="ids.integerLabel"
          :disabled="disabled"
          @update:model-value="setInteger"
        />
        <span :id="ids.integerLabel">{{ label('整數', 'Integer') }}</span>
      </div>

      <UiField :label="label('最小值', 'Min')" :for="ids.min" :invalid="minInvalid || rangeInvalid">
        <UiInput
          :id="ids.min"
          type="text"
          inputmode="decimal"
          :model-value="minDraft"
          :disabled="disabled"
          :invalid="minInvalid || rangeInvalid"
          :aria-describedby="minInvalid ? ids.minErr : rangeInvalid ? ids.rangeErr : undefined"
          @input="onMinInput(($event.target as HTMLInputElement).value)"
        />
        <span v-if="minInvalid" :id="ids.minErr" class="slot-opts__error">{{ label('請輸入有效數字', 'Enter a valid number') }}</span>
      </UiField>

      <UiField :label="label('最大值', 'Max')" :for="ids.max" :invalid="maxInvalid || rangeInvalid">
        <UiInput
          :id="ids.max"
          type="text"
          inputmode="decimal"
          :model-value="maxDraft"
          :disabled="disabled"
          :invalid="maxInvalid || rangeInvalid"
          :aria-describedby="maxInvalid ? ids.maxErr : rangeInvalid ? ids.rangeErr : undefined"
          @input="onMaxInput(($event.target as HTMLInputElement).value)"
        />
        <span v-if="maxInvalid" :id="ids.maxErr" class="slot-opts__error">{{ label('請輸入有效數字', 'Enter a valid number') }}</span>
        <span v-if="rangeInvalid" :id="ids.rangeErr" class="slot-opts__error">{{ label('最小值不可大於最大值', 'Min cannot be greater than max') }}</span>
      </UiField>

      <UiField :label="label('單位', 'Unit')" :for="ids.unit">
        <UiInput :id="ids.unit" type="text" :model-value="unitDraft" :disabled="disabled" @input="onUnitInput(($event.target as HTMLInputElement).value)" />
      </UiField>
    </template>

    <template v-else-if="props.kind === 'IMAGE'">
      <UiChoice
        :label="label('數量', 'Count')"
        :options="imageItems"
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
      <span class="slot-opts__label">{{ label('項目欄位', 'Item fields') }}</span>
      <SubFieldsEditor
        :label="label('項目欄位', 'Item fields')"
        :fields="listFields"
        :type-choices="typeChoices"
        :disabled="disabled"
        @update:fields="setListFields"
      />
    </template>

    <template v-else-if="props.kind === 'TABLE'">
      <span class="slot-opts__label">{{ label('欄位', 'Columns') }}</span>
      <SubFieldsEditor
        :label="label('欄位', 'Columns')"
        :fields="tableOptions.columns"
        :type-choices="typeChoices"
        :disabled="disabled"
        @update:fields="setColumns"
      />
      <span class="slot-opts__label">{{ label('預設檢視', 'Default view') }}</span>
      <UiChoice
        :label="label('預設檢視', 'Default view')"
        :options="viewItems"
        :model-value="tableOptions.defaultView"
        :disabled="disabled"
        @update:model-value="setDefaultView"
      />
    </template>

    <p v-else-if="hasNoOptions" class="slot-opts__muted">{{ label('此類型沒有額外設定', 'No extra options') }}</p>
  </div>
</template>

<style scoped>
.slot-opts { display: grid; gap: var(--cat-space-3); }
.slot-opts__switch { display: flex; align-items: center; gap: var(--cat-space-2); }
.slot-opts__label { color: var(--cat-sub); font: 500 var(--cat-text-sm) / 1.3 var(--cat-font-sans); }
.slot-opts__muted { margin: 0; color: var(--cat-sub); }
.slot-opts__error { color: var(--cat-danger); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-sans); }
</style>
