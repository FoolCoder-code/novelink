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
  type ListOptions,
  type SubField,
  type Value,
} from '@/db/slots'
import { FIELD_COMPONENTS } from '../index'
import type { FieldProps } from '../types'

type Row = Record<string, unknown>

const props = defineProps<FieldProps>()
const emit = defineEmits<{ 'update:modelValue': [value: Value] }>()
const bilingual = useLabel()

const fields = computed<SubField[]>(() => (props.options as ListOptions).itemFields)
const rows = computed<Row[]>(() => (Array.isArray(props.modelValue) ? (props.modelValue as Row[]) : []))

const view = ref<'list' | 'fields'>('list')
const viewOptions = computed(() => [
  { value: 'list', label: bilingual('清單', 'List') },
  { value: 'fields', label: bilingual('欄位', 'Fields') },
])

const sort = ref('manual')
const group = ref('none')

const sortOptions = computed(() => [
  { value: 'manual', label: bilingual('手動', 'Manual') },
  ...fields.value.map((field) => ({ value: `f:${field.id}`, label: field.name || field.id })),
])
const groupOptions = computed(() => [
  { value: 'none', label: bilingual('無', 'None') },
  ...fields.value
    .filter((field) => field.kind === 'TEXT' || field.kind === 'SELECT')
    .map((field) => ({ value: `f:${field.id}`, label: field.name || field.id })),
])

function findField(key: string, list: SubField[]): SubField | undefined {
  return list.find((field) => `f:${field.id}` === key)
}

const sortField = computed(() => findField(sort.value, fields.value))
const groupField = computed(() => {
  const field = findField(group.value, fields.value)
  return field && (field.kind === 'TEXT' || field.kind === 'SELECT') ? field : undefined
})
const isManual = computed(() => sortField.value === undefined)

const ordered = computed(() => {
  const indexed = rows.value.map((row, index) => ({ row, index }))
  const field = sortField.value
  if (!field) return indexed
  return indexed.sort((a, b) => compareCells(field, cellValue(a.row, field), cellValue(b.row, field)))
})

const groups = computed(() => {
  const field = groupField.value
  if (!field) return [{ key: 0, label: null, items: ordered.value }]
  const buckets = new Map<string, { row: Row; index: number }[]>()
  for (const item of ordered.value) {
    const label = groupLabel(field, cellValue(item.row, field))
    buckets.set(label, [...(buckets.get(label) ?? []), item])
  }
  return [...buckets].map(([label, items], key) => ({ key, label, items }))
})

function sortKey(field: SubField, value: unknown): number | string | null {
  if (isEmptyValue(field.kind, value as Value)) return null
  if (field.kind === 'NUMBER') return value as number
  if (field.kind === 'DATE') {
    const date = value as DateValue
    return date.year * 10000 + (date.month ?? 0) * 100 + (date.day ?? 0)
  }
  return summarizeValue(field.kind, field.options, value as Value, { entryNames: props.lookup?.names })
}

function compareCells(field: SubField, a: unknown, b: unknown): number {
  const ka = sortKey(field, a)
  const kb = sortKey(field, b)
  if (ka === null || kb === null) return Number(ka === null) - Number(kb === null)
  if (typeof ka === 'number' && typeof kb === 'number') return ka - kb
  return String(ka).localeCompare(String(kb), 'zh-Hant')
}

function groupLabel(field: SubField, value: unknown): string {
  if (isEmptyValue(field.kind, value as Value)) return bilingual('（空）', '(Empty)')
  return summarizeValue(field.kind, field.options, value as Value, {})
}

function cellValue(row: Row, field: SubField): unknown {
  return row[field.id] === undefined ? defaultValue(field.kind, field.options) : row[field.id]
}

function cellId(index: number, field: SubField): string {
  return `${props.inputId}-${index}-${field.id}`
}

function cellName(index: number, field: SubField): string {
  return `${field.name || field.id}${bilingual(`（第 ${index + 1} 項）`, `(Item ${index + 1})`)}`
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

function moveItem(index: number, delta: number): void {
  const target = index + delta
  if (target < 0 || target >= rows.value.length) return
  const next = [...rows.value]
  ;[next[index], next[target]] = [next[target], next[index]]
  commit(next)
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}
</script>

<template>
  <div
    class="nl-slot__box list-field"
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
      @update:view="view = $event as 'list' | 'fields'"
    />

    <template v-if="fields.length">
    <section v-for="section in groups" :key="section.key" class="list-field__group">
      <p v-if="section.label !== null" class="list-field__group-head">{{ section.label }}</p>
      <ol class="list-field__items">
      <li v-for="item in section.items" :key="item.index" class="list-field__item">
        <span class="list-field__index nl-num">{{ pad(item.index + 1) }}</span>
        <div class="list-field__cells" :class="{ 'list-field__cells--fields': view === 'fields' }">
          <div v-for="field in fields" :key="field.id" class="list-field__cell">
            <label class="list-field__name" :for="cellId(item.index, field)">{{ field.name || field.id }}</label>
            <component
              :is="FIELD_COMPONENTS[field.kind]"
              :model-value="cellValue(item.row, field)"
              :options="field.options"
              :input-id="cellId(item.index, field)"
              :aria-label="cellName(item.index, field)"
              :disabled="disabled"
              :lookup="lookup"
              @update:model-value="setCell(item.index, field, $event as Value)"
            />
          </div>
        </div>
        <div class="list-field__actions">
          <template v-if="isManual">
            <button
              type="button"
              class="nl-btn nl-btn--ghost nl-btn--xs list-field__icon"
              :aria-label="bilingual('上移', 'Move up')"
              :disabled="disabled || item.index === 0"
              @click="moveItem(item.index, -1)"
            >
              <ArrowUp />
            </button>
            <button
              type="button"
              class="nl-btn nl-btn--ghost nl-btn--xs list-field__icon"
              :aria-label="bilingual('下移', 'Move down')"
              :disabled="disabled || item.index === rows.length - 1"
              @click="moveItem(item.index, 1)"
            >
              <ArrowDown />
            </button>
          </template>
          <button
            type="button"
            class="nl-btn nl-btn--ghost nl-btn--xs list-field__icon"
            :aria-label="bilingual(`移除第 ${item.index + 1} 項`, `Remove item ${item.index + 1}`)"
            :disabled="disabled"
            @click="removeItem(item.index)"
          >
            <X />
          </button>
        </div>
      </li>
      </ol>
    </section>
    </template>

    <button
      v-if="fields.length"
      :id="inputId"
      type="button"
      class="nl-pill__add list-field__add"
      :disabled="disabled"
      @click="addItem"
    >
      + {{ bilingual('新增項目', 'Add item') }}
    </button>
    <button v-else :id="inputId" type="button" class="nl-pill__add list-field__add" disabled>
      {{ bilingual('尚未設定欄位', 'Fields not set') }}
    </button>
  </div>
</template>

<style scoped>
.list-field {
  flex-direction: column;
  flex-wrap: nowrap;
  align-items: stretch;
  width: 100%;
  min-width: 0;
  gap: 8px;
  padding: 8px;
}
.list-field[aria-invalid='true'] {
  border-color: var(--danger);
}
.list-field :deep(.nl-vb) {
  flex-wrap: wrap;
  min-width: 0;
  max-width: 100%;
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
  align-items: center;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
}
.list-field :deep(.nl-input) {
  height: var(--control-sm);
  padding: 0 8px;
  font-size: 12px;
}
.list-field__index {
  flex: none;
  min-width: 22px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-muted);
}
.list-field__cells {
  display: flex;
  flex: 1;
  flex-wrap: nowrap;
  gap: 6px;
  min-width: 0;
}
.list-field__cells--fields {
  flex-wrap: wrap;
  gap: 8px;
}
/* Narrower than this, a field takes a line of its own. */
.list-field__cells--fields .list-field__cell {
  flex: 1 1 12em;
}
.list-field__cell {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  max-width: 100%;
}
.list-field__cell > * {
  min-width: 0;
  max-width: 100%;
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
