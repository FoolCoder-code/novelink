<script setup lang="ts">
import { computed, ref } from 'vue'
import { X } from 'lucide-vue-next'
import ViewBar from '@/components/db/ViewBar.vue'
import { defaultValue, type ListOptions, type SubField, type Value } from '@/db/slots'
import { FIELD_COMPONENTS } from '../index'
import type { FieldProps } from '../types'

type Row = Record<string, unknown>

const props = defineProps<FieldProps>()
const emit = defineEmits<{ 'update:modelValue': [value: Value] }>()

const fields = computed<SubField[]>(() => (props.options as ListOptions).itemFields)
const rows = computed<Row[]>(() => (Array.isArray(props.modelValue) ? (props.modelValue as Row[]) : []))

const view = ref<'list' | 'fields'>('list')
const viewOptions = [
  { value: 'list', label: '清單 List' },
  { value: 'fields', label: '欄位 Fields' },
]

const items = computed(() => rows.value.map((row, index) => ({ row, index })))

function cellValue(row: Row, field: SubField): unknown {
  return row[field.id] === undefined ? defaultValue(field.kind, field.options) : row[field.id]
}

function cellId(index: number, field: SubField): string {
  return `${props.inputId}-${index}-${field.id}`
}

function commit(next: Row[]): void {
  emit('update:modelValue', next)
}

function setCell(index: number, field: SubField, value: Value): void {
  commit(rows.value.map((row, i) => (i === index ? { ...row, [field.id]: value } : row)))
}

function addItem(): void {
  const item = Object.fromEntries(fields.value.map((field) => [field.id, defaultValue(field.kind, field.options)]))
  commit([...rows.value, item])
}

function removeItem(index: number): void {
  commit(rows.value.filter((_, i) => i !== index))
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}
</script>

<template>
  <div class="nl-slot__box list-field" role="group" :aria-invalid="invalid ? 'true' : undefined">
    <ViewBar :view-options="viewOptions" :view="view" @update:view="view = $event as 'list' | 'fields'" />

    <ol v-if="fields.length" class="list-field__items">
      <li v-for="item in items" :key="item.index" class="list-field__item">
        <span class="list-field__index nl-num">{{ pad(item.index + 1) }}</span>
        <div class="list-field__cells" :class="{ 'list-field__cells--fields': view === 'fields' }">
          <div v-for="field in fields" :key="field.id" class="list-field__cell">
            <label class="list-field__name" :for="cellId(item.index, field)">{{ field.name || field.id }}</label>
            <component
              :is="FIELD_COMPONENTS[field.kind]"
              :model-value="cellValue(item.row, field)"
              :options="field.options"
              :input-id="cellId(item.index, field)"
              :disabled="disabled"
              :lookup="lookup"
              @update:model-value="setCell(item.index, field, $event as Value)"
            />
          </div>
        </div>
        <div class="list-field__actions">
          <button
            type="button"
            class="nl-btn nl-btn--ghost nl-btn--xs list-field__icon"
            :aria-label="`移除第 ${item.index + 1} 項`"
            :disabled="disabled"
            @click="removeItem(item.index)"
          >
            <X />
          </button>
        </div>
      </li>
    </ol>

    <button
      v-if="fields.length"
      :id="inputId"
      type="button"
      class="nl-pill__add list-field__add"
      :disabled="disabled"
      @click="addItem"
    >
      + 新增項目 Add item
    </button>
    <button v-else :id="inputId" type="button" class="nl-pill__add list-field__add" disabled>
      尚未設定欄位 Fields not set
    </button>
  </div>
</template>

<style scoped>
.list-field {
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  padding: 8px;
}
.list-field[aria-invalid='true'] {
  border-color: var(--danger);
}
.list-field__items {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.list-field__item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}
.list-field__index {
  flex: none;
  min-width: 22px;
  padding-top: 6px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-muted);
}
.list-field__cells {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}
.list-field__cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.list-field__cells:not(.list-field__cells--fields) .list-field__name {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
.list-field__name {
  font-size: 11px;
  color: var(--ink-muted);
}
.list-field__actions {
  display: flex;
  flex: none;
  gap: 2px;
  padding-top: 2px;
}
.list-field__icon {
  width: 24px;
  padding: 0;
}
.list-field__add {
  align-self: flex-start;
}
.list-field button:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
</style>
