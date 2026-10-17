<script setup lang="ts">
import { computed, useId } from 'vue'
import { ChevronDown, ChevronUp, X } from 'lucide-vue-next'
import {
  SIMPLE_KINDS,
  SLOT_KIND_LABELS,
  defaultOptions,
  newChoiceId,
  validateSlotName,
  type Choice,
  type Options,
  type RelationOptions,
  type SelectOptions,
  type SimpleKind,
  type SubField,
} from '@/db/slots'
import { useLabel } from '@/i18n/label'
import ChoicesEditor from './ChoicesEditor.vue'
import RelationEditor from './RelationEditor.vue'

const props = withDefaults(
  defineProps<{
    fields: SubField[]
    label: string
    typeChoices?: { id: string; name: string }[]
    disabled?: boolean
  }>(),
  { typeChoices: () => [], disabled: false },
)

const emit = defineEmits<{ 'update:fields': [fields: SubField[]] }>()

// Named translate, not label, because the `label` prop already uses that name.
const translate = useLabel()

const uid = useId()

const nameErrors = computed(() =>
  props.fields.map((field, i) =>
    validateSlotName(
      field.name,
      props.fields.filter((_, j) => j !== i).map((other) => other.name),
    ),
  ),
)

const errorId = (index: number) => `${uid}-err-${index}`

function emitFields(next: SubField[]) {
  if (props.disabled) return
  emit('update:fields', next)
}

function replace(index: number, next: SubField) {
  emitFields(props.fields.map((field, i) => (i === index ? next : field)))
}

function setName(index: number, name: string) {
  replace(index, { ...props.fields[index], name } as SubField)
}

function setOptions(index: number, options: Options) {
  replace(index, { ...props.fields[index], options } as SubField)
}

function setKind(index: number, kind: SimpleKind) {
  const field = props.fields[index]
  replace(index, { id: field.id, name: field.name, kind, options: defaultOptions(kind) } as SubField)
}

function move(index: number, delta: number) {
  const target = index + delta
  if (target < 0 || target >= props.fields.length) return
  const next = [...props.fields]
  ;[next[index], next[target]] = [next[target], next[index]]
  emitFields(next)
}

function remove(index: number) {
  emitFields(props.fields.filter((_, i) => i !== index))
}

function add() {
  const field: SubField = { id: newChoiceId(), name: '', kind: 'TEXT', options: {} }
  emitFields([...props.fields, field])
}

function choicesOf(field: SubField): Choice[] {
  return (field.options as SelectOptions).choices
}

function relationOf(field: SubField): RelationOptions {
  return field.options as RelationOptions
}
</script>

<template>
  <div class="subfields" role="group" :aria-label="label">
    <div v-for="(field, i) in fields" :key="field.id" class="subfields__item">
      <div class="subfields__head">
        <div class="subfields__cell">
          <input
            class="nl-input"
            type="text"
            :value="field.name"
            :aria-label="translate(`欄位 ${i + 1} 名稱`, `Field ${i + 1} name`)"
            :aria-invalid="nameErrors[i] ? true : undefined"
            :aria-describedby="nameErrors[i] ? errorId(i) : undefined"
            :disabled="disabled"
            @input="setName(i, ($event.target as HTMLInputElement).value)"
          />
          <span v-if="nameErrors[i]" :id="errorId(i)" class="subfields__error">{{ nameErrors[i] }}</span>
        </div>
        <select
          class="nl-input subfields__kind"
          :aria-label="translate(`欄位 ${i + 1} 類型`, `Field ${i + 1} kind`)"
          :value="field.kind"
          :disabled="disabled"
          @change="setKind(i, ($event.target as HTMLSelectElement).value as SimpleKind)"
        >
          <option v-for="kind in SIMPLE_KINDS" :key="kind" :value="kind">{{ SLOT_KIND_LABELS[kind] }}</option>
        </select>
        <button
          type="button"
          class="nl-btn nl-btn--ghost nl-btn--xs"
          :aria-label="translate('上移', 'Move up')"
          :disabled="disabled || i === 0"
          @click="move(i, -1)"
        >
          <ChevronUp :size="14" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="nl-btn nl-btn--ghost nl-btn--xs"
          :aria-label="translate('下移', 'Move down')"
          :disabled="disabled || i === fields.length - 1"
          @click="move(i, 1)"
        >
          <ChevronDown :size="14" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="nl-btn nl-btn--ghost nl-btn--xs"
          :aria-label="translate(`移除欄位 ${field.name}`, `Remove field ${field.name}`)"
          :disabled="disabled"
          @click="remove(i)"
        >
          <X :size="14" aria-hidden="true" />
        </button>
      </div>

      <ChoicesEditor
        v-if="field.kind === 'SELECT'"
        :choices="choicesOf(field)"
        :disabled="disabled"
        @update:choices="(choices) => setOptions(i, { choices } as SelectOptions)"
      />
      <RelationEditor
        v-else-if="field.kind === 'RELATION'"
        :options="relationOf(field)"
        :type-choices="typeChoices"
        :disabled="disabled"
        @update:options="(options) => setOptions(i, options)"
      />
    </div>
    <button type="button" class="nl-pill__add" :disabled="disabled" @click="add">＋ {{ translate('新增欄位', 'Add field') }}</button>
  </div>
</template>

<style scoped>
.subfields {
  display: grid;
  gap: 8px;
  justify-items: start;
}

.subfields__item {
  display: grid;
  gap: 8px;
  width: 100%;
  padding: 8px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface-3);
  box-sizing: border-box;
}

.subfields__head {
  display: flex;
  align-items: flex-start;
  gap: 4px;
}

.subfields__cell {
  display: grid;
  gap: 4px;
  flex: 1;
  min-width: 0;
}

.subfields__cell .nl-input,
.subfields__kind {
  width: 100%;
}

.subfields__kind {
  flex: none;
  width: 110px;
}

.subfields__error {
  font-size: 12px;
  color: var(--danger);
}

.subfields .nl-btn {
  flex: none;
  width: 24px;
  height: 24px;
  padding: 0;
}

.subfields .nl-pill__add:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}
</style>
