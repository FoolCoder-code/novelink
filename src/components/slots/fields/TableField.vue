<script setup lang="ts">
import { computed, ref } from 'vue'
import { X } from 'lucide-vue-next'
import ViewBar from '@/components/db/ViewBar.vue'
import { defaultValue, type SimpleKind, type SubField, type TableOptions, type Value } from '@/db/slots'
import { FIELD_COMPONENTS } from '../index'
import type { FieldProps } from '../types'

type Row = Record<string, unknown>

const KIND_SHORT: Record<SimpleKind, string> = {
  TEXT: 'TEXT',
  NUMBER: 'NUM',
  DATE: 'DATE',
  SELECT: 'SELECT',
  RELATION: 'RELATION',
}

const props = defineProps<FieldProps>()
const emit = defineEmits<{ 'update:modelValue': [value: Value] }>()

const columns = computed<SubField[]>(() => (props.options as TableOptions).columns)
const rows = computed<Row[]>(() => (Array.isArray(props.modelValue) ? (props.modelValue as Row[]) : []))

const view = ref<'table' | 'list' | 'cards'>((props.options as TableOptions).defaultView)
const viewOptions = [
  { value: 'table', label: '表格 Table' },
  { value: 'list', label: '清單 List' },
  { value: 'cards', label: '卡片 Cards' },
]

const items = computed(() => rows.value.map((row, index) => ({ row, index })))

function cellValue(row: Row, column: SubField): unknown {
  return row[column.id] === undefined ? defaultValue(column.kind, column.options) : row[column.id]
}

function cellId(index: number, column: SubField): string {
  return `${props.inputId}-${index}-${column.id}`
}

function commit(next: Row[]): void {
  emit('update:modelValue', next)
}

function setCell(index: number, column: SubField, value: Value): void {
  commit(rows.value.map((row, i) => (i === index ? { ...row, [column.id]: value } : row)))
}

function addRow(): void {
  const row = Object.fromEntries(columns.value.map((column) => [column.id, defaultValue(column.kind, column.options)]))
  commit([...rows.value, row])
}

function removeRow(index: number): void {
  commit(rows.value.filter((_, i) => i !== index))
}
</script>

<template>
  <div class="nl-slot__box table-field" role="group" :aria-invalid="invalid ? 'true' : undefined">
    <ViewBar :view-options="viewOptions" :view="view" @update:view="view = $event as 'table' | 'list' | 'cards'" />

    <template v-if="columns.length">
      <div v-if="view === 'table'" class="table-field__scroll">
        <table class="table-field__table">
          <thead>
            <tr>
              <th v-for="column in columns" :key="column.id" scope="col">
                {{ column.name || column.id }}
                <span class="table-field__kind">{{ KIND_SHORT[column.kind] }}</span>
              </th>
              <th scope="col"><span class="sr-only">操作 Actions</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in items" :key="item.index">
              <td v-for="column in columns" :key="column.id">
                <component
                  :is="FIELD_COMPONENTS[column.kind]"
                  :model-value="cellValue(item.row, column)"
                  :options="column.options"
                  :input-id="cellId(item.index, column)"
                  :disabled="disabled"
                  :lookup="lookup"
                  @update:model-value="setCell(item.index, column, $event as Value)"
                />
              </td>
              <td class="table-field__actions">
                <button
                  type="button"
                  class="nl-btn nl-btn--ghost nl-btn--xs table-field__icon"
                  :aria-label="`移除第 ${item.index + 1} 列`"
                  :disabled="disabled"
                  @click="removeRow(item.index)"
                >
                  <X />
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>

    <button
      v-if="columns.length"
      :id="inputId"
      type="button"
      class="nl-pill__add table-field__add"
      :disabled="disabled"
      @click="addRow"
    >
      + 新增列 Add row
    </button>
    <button v-else :id="inputId" type="button" class="nl-pill__add table-field__add" disabled>
      尚未設定欄位 Fields not set
    </button>
  </div>
</template>

<style scoped>
.table-field {
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  padding: 8px;
}
.table-field[aria-invalid='true'] {
  border-color: var(--danger);
}
.table-field__scroll {
  overflow-x: auto;
}
.table-field__table {
  width: 100%;
  border-collapse: collapse;
}
.table-field__table th,
.table-field__table td {
  padding: 6px 8px;
  border-bottom: 1px solid var(--border);
  text-align: left;
  vertical-align: top;
}
.table-field__table th {
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 400;
  color: var(--ink-muted);
  white-space: nowrap;
}
.table-field__kind {
  margin-left: 4px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-disabled);
}
.table-field__actions {
  width: 32px;
}
.table-field__icon {
  width: 24px;
  padding: 0;
}
.table-field__add {
  align-self: flex-start;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
.table-field button:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
</style>
