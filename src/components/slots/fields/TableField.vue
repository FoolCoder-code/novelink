<script setup lang="ts">
import { computed, ref } from 'vue'
import UiChipButton from '@/ui/UiChipButton.vue'
import UiFieldBox from '@/ui/UiFieldBox.vue'
import UiIcon from '@/ui/UiIcon.vue'
import UiIconButton from '@/ui/UiIconButton.vue'
import ViewBar from '@/ui/UiViewBar.vue'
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
  <UiFieldBox
    class="table-field"
    role="group"
    data-ui-size="stack"
    :invalid="invalid"
    :aria-invalid="invalid ? 'true' : undefined"
    :disabled="disabled"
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
                <UiIconButton
                  v-if="isManual"
                  class="table-field__icon"
                  icon="arrow-up"
                  :label="bilingual('上移', 'Move up')"
                  :disabled="disabled || item.index === 0"
                  @click="moveRow(item.index, -1)"
                />
                <UiIconButton
                  v-if="isManual"
                  class="table-field__icon"
                  icon="arrow-down"
                  :label="bilingual('下移', 'Move down')"
                  :disabled="disabled || item.index === rows.length - 1"
                  @click="moveRow(item.index, 1)"
                />
                <UiIconButton
                  class="table-field__icon"
                  icon="close"
                  :label="bilingual(`移除第 ${item.index + 1} 列`, `Remove row ${item.index + 1}`)"
                  :disabled="disabled"
                  @click="removeRow(item.index)"
                />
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
                <UiIconButton
                  v-if="isManual"
                  class="table-field__icon"
                  icon="arrow-up"
                  :label="bilingual('上移', 'Move up')"
                  :disabled="disabled || item.index === 0"
                  @click="moveRow(item.index, -1)"
                />
                <UiIconButton
                  v-if="isManual"
                  class="table-field__icon"
                  icon="arrow-down"
                  :label="bilingual('下移', 'Move down')"
                  :disabled="disabled || item.index === rows.length - 1"
                  @click="moveRow(item.index, 1)"
                />
                <UiIconButton
                  class="table-field__icon"
                  icon="close"
                  :label="bilingual(`移除第 ${item.index + 1} 列`, `Remove row ${item.index + 1}`)"
                  :disabled="disabled"
                  @click="removeRow(item.index)"
                />
              </div>
            </li>
          </ol>
        </section>
      </template>
    </template>

    <UiChipButton
      v-if="columns.length"
      :id="inputId"
      class="table-field__add"
      :disabled="disabled"
      @click="addRow"
    >
      <UiIcon name="plus" :size="14" />{{ bilingual('新增列', 'Add row') }}
    </UiChipButton>
    <UiChipButton v-else :id="inputId" class="table-field__add" disabled>
      {{ bilingual('尚未設定欄位', 'Fields not set') }}
    </UiChipButton>
  </UiFieldBox>
</template>

<style scoped>
.table-field { flex-direction: column; flex-wrap: nowrap; align-items: stretch; width: 100%; gap: var(--cat-space-2); padding: var(--cat-space-2); }
.table-field :deep(.ui-vb) { flex-wrap: wrap; min-width: 0; max-width: 100%; }
.table-field__scroll { overflow-x: auto; }
.table-field__table { width: 100%; border-collapse: collapse; }
.table-field__table :deep([data-ui='input']) { width: 0; min-width: 100%; }
.table-field__table th, .table-field__table td { padding: var(--cat-space-1) var(--cat-space-2); border-bottom: 1px solid var(--cat-line); text-align: left; vertical-align: middle; }
.table-field__table th { font: 400 var(--cat-text-sm) / 1 var(--cat-font-mono); color: var(--cat-sub); white-space: nowrap; }
.table-field__group-row th { background: var(--cat-bg); }
.table-field__kind { margin-left: var(--cat-space-1); font: 400 var(--cat-text-sm) / 1 var(--cat-font-mono); color: var(--cat-sub); }
.table-field__group-head { margin: var(--cat-space-1) 0 0; font: 400 var(--cat-text-sm) / 1 var(--cat-font-mono); color: var(--cat-sub); }
.table-field__records { display: flex; flex-direction: column; gap: var(--cat-space-2); margin: 0; padding: 0; list-style: none; }
.table-field__block { display: flex; flex-wrap: wrap; align-items: flex-start; gap: var(--cat-space-2) var(--cat-space-3); padding: var(--cat-space-2) 0; border-bottom: 1px solid var(--cat-line); }
.table-field__card { display: flex; flex-wrap: wrap; align-items: flex-start; gap: var(--cat-space-2) var(--cat-space-3); padding: var(--cat-space-3); border: 1px solid var(--cat-ink); border-radius: var(--cat-radius); background: var(--cat-panel); }
.table-field__field { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.table-field__name { font-size: var(--cat-text-sm); color: var(--cat-sub); }
.table-field__actions { display: flex; gap: 2px; margin-left: auto; }
.table-field__add { align-self: flex-start; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
</style>
