<script setup lang="ts">
import { computed, ref } from 'vue'
import { ArrowDown, ArrowUp, X } from 'lucide-vue-next'
import ViewBar from '@/components/db/ViewBar.vue'
import { useLabel } from '@/i18n/label'
import {
  defaultValue,
  isEmptyValue,
  summarizeValue,
  type DateValue,
  type SimpleKind,
  type SubField,
  type TableOptions,
  type Value,
} from '@/db/slots'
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
const bilingual = useLabel()

const columns = computed<SubField[]>(() => (props.options as TableOptions).columns)
const rows = computed<Row[]>(() => (Array.isArray(props.modelValue) ? (props.modelValue as Row[]) : []))

const view = ref<'table' | 'list' | 'cards'>((props.options as TableOptions).defaultView)
const viewOptions = computed(() => [
  { value: 'table', label: bilingual('表格', 'Table') },
  { value: 'list', label: bilingual('清單', 'List') },
  { value: 'cards', label: bilingual('卡片', 'Cards') },
])

const sort = ref('manual')
const group = ref('none')

const sortOptions = computed(() => [
  { value: 'manual', label: bilingual('手動', 'Manual') },
  ...columns.value.map((column) => ({ value: `f:${column.id}`, label: column.name || column.id })),
])
const groupOptions = computed(() => [
  { value: 'none', label: bilingual('無', 'None') },
  ...columns.value.map((column) => ({ value: `f:${column.id}`, label: column.name || column.id })),
])

function findColumn(key: string): SubField | undefined {
  return columns.value.find((column) => `f:${column.id}` === key)
}

const sortColumn = computed(() => findColumn(sort.value))
const groupColumn = computed(() => findColumn(group.value))
const isManual = computed(() => sortColumn.value === undefined)

const ordered = computed(() => {
  const indexed = rows.value.map((row, index) => ({ row, index }))
  const column = sortColumn.value
  if (!column) return indexed
  return indexed.sort((a, b) => compareCells(column, cellValue(a.row, column), cellValue(b.row, column)))
})

const groups = computed(() => {
  const column = groupColumn.value
  if (!column) return [{ key: 0, label: null, items: ordered.value }]
  const buckets = new Map<string, { row: Row; index: number }[]>()
  for (const item of ordered.value) {
    const label = groupLabel(column, cellValue(item.row, column))
    buckets.set(label, [...(buckets.get(label) ?? []), item])
  }
  return [...buckets].map(([label, items], key) => ({ key, label, items }))
})

function cellValue(row: Row, column: SubField): unknown {
  return row[column.id] === undefined ? defaultValue(column.kind, column.options) : row[column.id]
}

function cellId(index: number, column: SubField): string {
  return `${props.inputId}-${index}-${column.id}`
}

function sortKey(column: SubField, value: unknown): number | string | null {
  if (isEmptyValue(column.kind, value as Value)) return null
  if (column.kind === 'NUMBER') return value as number
  if (column.kind === 'DATE') {
    const date = value as DateValue
    return date.year * 10000 + (date.month ?? 0) * 100 + (date.day ?? 0)
  }
  return summarizeValue(column.kind, column.options, value as Value, { entryNames: props.lookup?.names })
}

function compareCells(column: SubField, a: unknown, b: unknown): number {
  const ka = sortKey(column, a)
  const kb = sortKey(column, b)
  if (ka === null || kb === null) return Number(ka === null) - Number(kb === null)
  if (typeof ka === 'number' && typeof kb === 'number') return ka - kb
  return String(ka).localeCompare(String(kb), 'zh-Hant')
}

function groupLabel(column: SubField, value: unknown): string {
  if (isEmptyValue(column.kind, value as Value)) return bilingual('（空）', '(Empty)')
  return summarizeValue(column.kind, column.options, value as Value, {})
}

function cellName(index: number, column: SubField): string {
  return `${column.name || column.id}${bilingual(`（第 ${index + 1} 列）`, `(Row ${index + 1})`)}`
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

function moveRow(index: number, delta: number): void {
  const target = index + delta
  if (target < 0 || target >= rows.value.length) return
  const next = [...rows.value]
  ;[next[index], next[target]] = [next[target], next[index]]
  commit(next)
}
</script>

<template>
  <div
    class="nl-slot__box table-field"
    role="group"
    :aria-invalid="invalid ? 'true' : undefined"
    :aria-disabled="disabled ? 'true' : undefined"
    :inert="disabled || undefined"
  >
    <ViewBar
      compact
      :sort-options="sortOptions"
      :sort="sort"
      :group-options="groupOptions"
      :group="group"
      :view-options="viewOptions"
      :view="view"
      @update:sort="sort = $event"
      @update:group="group = $event"
      @update:view="view = $event as 'table' | 'list' | 'cards'"
    />

    <template v-if="columns.length">
      <div v-if="view === 'table'" class="table-field__scroll">
        <table class="table-field__table">
          <thead>
            <tr>
              <th v-for="column in columns" :key="column.id" scope="col">
                {{ column.name || column.id }}
                <span class="table-field__kind">{{ KIND_SHORT[column.kind] }}</span>
              </th>
              <th scope="col"><span class="sr-only">{{ bilingual('操作', 'Actions') }}</span></th>
            </tr>
          </thead>
          <tbody v-for="section in groups" :key="section.key">
            <tr v-if="section.label !== null" class="table-field__group-row">
              <th scope="rowgroup" :colspan="columns.length + 1">{{ section.label }}</th>
            </tr>
            <tr v-for="item in section.items" :key="item.index">
              <td v-for="column in columns" :key="column.id">
                <component
                  :is="FIELD_COMPONENTS[column.kind]"
                  :model-value="cellValue(item.row, column)"
                  :options="column.options"
                  :input-id="cellId(item.index, column)"
                  :aria-label="cellName(item.index, column)"
                  :disabled="disabled"
                  :lookup="lookup"
                  @update:model-value="setCell(item.index, column, $event as Value)"
                />
              </td>
              <td class="table-field__actions">
                <button
                  v-if="isManual"
                  type="button"
                  class="nl-btn nl-btn--ghost nl-btn--xs table-field__icon"
                  :aria-label="bilingual('上移', 'Move up')"
                  :disabled="disabled || item.index === 0"
                  @click="moveRow(item.index, -1)"
                >
                  <ArrowUp />
                </button>
                <button
                  v-if="isManual"
                  type="button"
                  class="nl-btn nl-btn--ghost nl-btn--xs table-field__icon"
                  :aria-label="bilingual('下移', 'Move down')"
                  :disabled="disabled || item.index === rows.length - 1"
                  @click="moveRow(item.index, 1)"
                >
                  <ArrowDown />
                </button>
                <button
                  type="button"
                  class="nl-btn nl-btn--ghost nl-btn--xs table-field__icon"
                  :aria-label="bilingual(`移除第 ${item.index + 1} 列`, `Remove row ${item.index + 1}`)"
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

      <template v-else>
        <section v-for="section in groups" :key="section.key" class="table-field__group">
          <p v-if="section.label !== null" class="table-field__group-head">{{ section.label }}</p>
          <ol class="table-field__records">
            <li
              v-for="item in section.items"
              :key="item.index"
              :class="view === 'cards' ? 'table-field__card' : 'table-field__block'"
            >
              <div v-for="column in columns" :key="column.id" class="table-field__field">
                <label class="table-field__name" :for="cellId(item.index, column)">{{ column.name || column.id }}</label>
                <component
                  :is="FIELD_COMPONENTS[column.kind]"
                  :model-value="cellValue(item.row, column)"
                  :options="column.options"
                  :input-id="cellId(item.index, column)"
                  :aria-label="cellName(item.index, column)"
                  :disabled="disabled"
                  :lookup="lookup"
                  @update:model-value="setCell(item.index, column, $event as Value)"
                />
              </div>
              <div class="table-field__actions">
                <button
                  v-if="isManual"
                  type="button"
                  class="nl-btn nl-btn--ghost nl-btn--xs table-field__icon"
                  :aria-label="bilingual('上移', 'Move up')"
                  :disabled="disabled || item.index === 0"
                  @click="moveRow(item.index, -1)"
                >
                  <ArrowUp />
                </button>
                <button
                  v-if="isManual"
                  type="button"
                  class="nl-btn nl-btn--ghost nl-btn--xs table-field__icon"
                  :aria-label="bilingual('下移', 'Move down')"
                  :disabled="disabled || item.index === rows.length - 1"
                  @click="moveRow(item.index, 1)"
                >
                  <ArrowDown />
                </button>
                <button
                  type="button"
                  class="nl-btn nl-btn--ghost nl-btn--xs table-field__icon"
                  :aria-label="bilingual(`移除第 ${item.index + 1} 列`, `Remove row ${item.index + 1}`)"
                  :disabled="disabled"
                  @click="removeRow(item.index)"
                >
                  <X />
                </button>
              </div>
            </li>
          </ol>
        </section>
      </template>
    </template>

    <button
      v-if="columns.length"
      :id="inputId"
      type="button"
      class="nl-pill__add table-field__add"
      :disabled="disabled"
      @click="addRow"
    >
      + {{ bilingual('新增列', 'Add row') }}
    </button>
    <button v-else :id="inputId" type="button" class="nl-pill__add table-field__add" disabled>
      {{ bilingual('尚未設定欄位', 'Fields not set') }}
    </button>
  </div>
</template>

<style scoped>
.table-field {
  flex-direction: column;
  flex-wrap: nowrap;
  align-items: stretch;
  width: 100%;
  min-width: 0;
  gap: 8px;
  padding: 8px;
}
.table-field[aria-invalid='true'] {
  border-color: var(--danger);
}
.table-field :deep(.nl-vb) {
  flex-wrap: wrap;
  min-width: 0;
  max-width: 100%;
}
.table-field__scroll {
  overflow-x: auto;
}
.table-field__table {
  width: 100%;
  border-collapse: collapse;
}
.table-field :deep(.nl-input) {
  height: var(--control-sm);
  padding: 0 8px;
  font-size: 12px;
}
.table-field__table :deep(.nl-input),
.table-field__table :deep(.nl-num__input) {
  width: 0;
  min-width: 100%;
}
.table-field__table th,
.table-field__table td {
  padding: 4px 8px;
  border-bottom: 1px solid var(--border);
  text-align: left;
  vertical-align: middle;
}
.table-field__table th {
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 400;
  color: var(--ink-muted);
  white-space: nowrap;
}
.table-field__group-row th {
  background: var(--surface-0);
}
.table-field__kind {
  margin-left: 4px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-disabled);
}
.table-field__group-head {
  margin: 4px 0 0;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-muted);
}
.table-field__records {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.table-field__block {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 8px 12px;
  padding: 6px 0;
  border-bottom: 1px solid var(--border);
}
.table-field__card {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 8px 12px;
  padding: 10px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-md);
  background: var(--surface-2);
}
.table-field__field {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.table-field__name {
  font-size: 11px;
  color: var(--ink-muted);
}
.table-field__actions {
  display: flex;
  gap: 2px;
  margin-left: auto;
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
